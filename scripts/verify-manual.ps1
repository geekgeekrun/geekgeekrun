#Requires -Version 5.1
<#
.SYNOPSIS
  P4 5.2 / 5.3 人工验收的日志采集器：启动打包产物 → 你手工操作 → 关闭后自动
  收集本次会话日志到 verify-results，供 agent 判定通过与否。

.DESCRIPTION
  做了什么：
    1. 以 GEEKGEEKRUN_ENABLE_LOG_TO_FILE=1 启动打包产物（主进程 console →
       <运行时目录>/log/{log,warn,error}.log）；
    2. 同时设 ELECTRON_ENABLE_LOGGING=1 并重定向 stdout/stderr——渲染层
       console（含 CSP / CORS / fetch 失败等关键报错）会转到浏览器进程 stdout；
    3. 记录会话开始时间，应用退出后只截取本次会话时间窗内的日志行；
    4. 快照 daemon.lock（端口/token 证据）、生成 summary.md（含你要口头确认的
       观察项清单）。

  默认使用真实运行时目录（~/.geekgeekrun）——5.2 要验证「真实守护进程 + 真实
  SQLite 数据」链路，隔离目录里没有数据。想跑全新环境加 -Isolated。

  操作步骤（应用启动后）：
    5.2：左侧「运行数据 → 开聊记录」等任一数据页，看表格是否出数据（非「暂无数据」）；
    5.3：保持一个任务运行（如自动开聊），同时反复刷新数据页，感受是否卡顿；
    完成后正常关闭应用，脚本自动收日志。

.EXAMPLE
  .\scripts\verify-manual.ps1                # 真实运行时目录（真实数据）
  .\scripts\verify-manual.ps1 -Isolated      # 全新隔离目录（无历史数据）
#>

param(
  [switch]$Isolated
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ExePath = Join-Path $RepoRoot 'packages\ui\dist\win-unpacked\geekgeekrun.exe'
if (-not (Test-Path -LiteralPath $ExePath)) {
  throw "找不到打包产物：$ExePath。先跑 pnpm --filter geekgeekrun-ui build:unpack"
}

$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$OutDir = Join-Path $RepoRoot 'verify-results' "$stamp-manual"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

# 运行时目录：默认真实 ~/.geekgeekrun（有历史数据）；-Isolated 用全新目录
if ($Isolated) {
  $RuntimeDir = Join-Path $OutDir 'runtime'
  New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null
} else {
  $RuntimeDir = Join-Path $HOME '.geekgeekrun'
}

$StdoutFile = Join-Path $OutDir 'app-stdout.log'
$StderrFile = Join-Path $OutDir 'app-stderr.log'

Write-Host '================ P4 人工验收日志采集 ================'
Write-Host "输出目录：$OutDir"
Write-Host "运行时目录：$RuntimeDir$(if ($Isolated) {'（隔离）'} else {'（真实数据）'})"
Write-Host ''
Write-Host '应用启动后请依次操作：'
Write-Host '  [5.2] 左侧「运行数据 → 开聊记录」（或任一数据页），确认表格出数据'
Write-Host '  [5.3] 开着一个运行中任务，同时反复刷新数据页，感受是否卡顿'
Write-Host '  完成后【正常关闭应用】，脚本会自动收日志并生成 summary。'
Write-Host ''

# 会话起点（本地时间）。日志行头是本地时间格式的 dayjs('YYYY-MM-DD HH:mm:ss.SSS')。
$SessionStart = Get-Date
$SessionStartStr = $SessionStart.ToString('yyyy-MM-dd HH:mm:ss.fff')

# 环境变量在 Start-Process 前设置，子进程继承
$env:GEEKGEEKRUN_ENABLE_LOG_TO_FILE = '1'
# ELECTRON_ENABLE_LOGGING：把渲染层 console（CSP/CORS/fetch 报错）转到浏览器进程 stdout
$env:ELECTRON_ENABLE_LOGGING = '1'
if ($Isolated) {
  $env:GEEKGEEKRUN_HOME = $RuntimeDir
}

Write-Host "启动：$ExePath"
Write-Host "（若应用已在运行请先退出它，单实例锁会让本次启动直接转发到旧实例）"
Write-Host ''

$proc = Start-Process -FilePath $ExePath -PassThru `
  -RedirectStandardOutput $StdoutFile -RedirectStandardError $StderrFile

Write-Host "应用已启动（PID=$($proc.Id)），等待你操作并关闭应用……"
try {
  $proc.WaitForExit()
} catch {
  Write-Host "等待进程退出时被打断：$_"
}
$ExitCode = $proc.ExitCode
$SessionEnd = Get-Date

Write-Host ''
Write-Host '应用已退出，开始收集本次会话日志……'

# —— 截取时间窗内的运行时日志（log/warn/error 追加模式，可能含历史会话） ——
function Copy-FilteredLog([string]$srcPath, [string]$destPath, [string]$startStr) {
  if (-not (Test-Path -LiteralPath $srcPath)) { return $false }
  $startTs = [datetime]::ParseExact($startStr, 'yyyy-MM-dd HH:mm:ss.fff', $null)
  $keep = $false
  $out = New-Object System.Collections.Generic.List[string]
  # 日志文件可能仍被 daemon 子进程以追加模式持有（应用退出后守护进程有宽限期），
  # 必须以 FileShare.ReadWrite 共享读，否则独占打开会抛「being used by another process」。
  $fs = [System.IO.File]::Open($srcPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
  try {
    $reader = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8, $true)
    try {
      while ($null -ne ($line = $reader.ReadLine())) {
        if ($line -match '^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})') {
          try {
            $ts = [datetime]::ParseExact($Matches[1], 'yyyy-MM-dd HH:mm:ss.fff', $null)
            $keep = $ts -ge $startTs
          } catch { $keep = $false }
        }
        if ($keep) { $out.Add($line) }
      }
    } finally { $reader.Dispose() }
  } finally { $fs.Dispose() }
  if ($out.Count -gt 0) {
    [System.IO.File]::WriteAllLines($destPath, $out)
    return $true
  }
  return $false
}

$logDir = Join-Path $RuntimeDir 'log'
$copied = @()
foreach ($name in @('log', 'warn', 'error')) {
  $src = Join-Path $logDir "$name.log"
  $dst = Join-Path $OutDir "runtime-$name.log"
  if (Copy-FilteredLog $src $dst $SessionStartStr) { $copied += "runtime-$name.log" }
}

# —— daemon.lock 快照（endpoint/token 证据） ——
$lockPath = Join-Path $RuntimeDir 'run\daemon.lock'
if (Test-Path -LiteralPath $lockPath) {
  Copy-Item -LiteralPath $lockPath -Destination (Join-Path $OutDir 'daemon.lock.snapshot') -Force
}

# —— 统计 stdout 里的关键报错线索（渲染层 console 经 ELECTRON_ENABLE_LOGGING 转来） ——
$errPatterns = 'Failed to fetch|Content Security Policy|CSP|CORS|Refused to connect|守护进程返回|TypeError|ERR_'
$errLines = @()
if (Test-Path -LiteralPath $StdoutFile) {
  $errLines = [System.IO.File]::ReadLines($StdoutFile) |
    Where-Object { $_ -match $errPatterns } | Select-Object -First 40
}

# —— summary ——
$summary = @(
  "# P4 5.2 / 5.3 人工验收 summary",
  '',
  "- 会话时间：$SessionStartStr ~ $($SessionEnd.ToString('yyyy-MM-dd HH:mm:ss.fff'))",
  "- 运行时目录：$RuntimeDir$(if ($Isolated) {'（隔离）'} else {'（真实数据）'})",
  "- 产物：$ExePath",
  "- 应用退出码：$ExitCode",
  "",
  "## 自动采集的证据",
  "- stdout/stderr（渲染层 console 经 ELECTRON_ENABLE_LOGGING 转入）：app-stdout.log / app-stderr.log",
  "- 本次会话运行时日志：$($copied -join ', ')",
  "- daemon.lock 快照：$(if (Test-Path (Join-Path $OutDir 'daemon.lock.snapshot')) {'daemon.lock.snapshot'} else {'（未见，daemon 可能未启动或已清理）'})",
  '',
  '## stdout 中命中的可疑报错（前 40 条，供 agent 判定）',
  $(if ($errLines) { $errLines | ForEach-Object { "- $_" } } else { '- （无）' }),
  '',
  '## 需你口头确认的观察项（回复时逐条给出）',
  '- [5.2] 数据页表格是否出数据？（出数据 / 「暂无数据」/ 报错弹窗）',
  '- [5.2] 若出数据：分页总数显示多少？',
  '- [5.3] 任务运行中反复刷新数据页，界面是否卡顿？（流畅 / 偶卡 / 明显卡）',
  '- 其他异常现象（截图更好）',
  ''
)
$summary | Set-Content -LiteralPath (Join-Path $OutDir 'summary.md') -Encoding utf8

Write-Host ''
Write-Host '================ 采集完成 ================'
Write-Host "目录：$OutDir"
Write-Host "可疑报错命中：$($errLines.Count) 条$(if ($errLines.Count -gt 0) {'（详见 summary.md）'})"
Write-Host ''
Write-Host '把整个目录发给 agent（或至少 summary.md + app-stdout.log + runtime-log.log），'
Write-Host '并附上上面 4 个观察项的口头结论，由 agent 综合判定 5.2 / 5.3 是否通过。'
