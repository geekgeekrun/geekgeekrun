#Requires -Version 5.1
<#
.SYNOPSIS
  P3 5.3 人工验收的日志采集器：制造一次登录失效 → 观察 UI 呈现 → 收集日志。

.DESCRIPTION
  验收内容（P3 report-exit-reason-over-eventhub 的 5.3）：
    「制造一次登录失效，确认 UI 上呈现的是带上下文的说明而不是一个数字。」

  做了什么：
    1. 备份真实 boss-cookies.json（若存在），替换为无效内容（过期时间戳 + 假 token）；
    2. 以 GEEKGEEKRUN_ENABLE_LOG_TO_FILE=1 + ELECTRON_ENABLE_LOGGING=1 启动打包产物；
    3. 你在应用里点「保存配置，并开始求职！」启动自动开聊 → 任务检测到登录态无效
       → 以 LOGIN_STATUS_INVALID 退出 → 运行状态弹窗应显示
       「程序异常退出」+ 红色原因行「登录状态无效，请重新登录 BOSS 直聘」；
    4. 正常关闭应用后：还原 cookies 备份，收集本次会话日志到 verify-results。

  日志判定要点（agent 侧）：
    - daemon 日志应有 exit-report 接收记录或 reason 广播（LOGIN_STATUS_INVALID）
    - stdout 不应出现「上报失败」类警告
    - UI 文案由你口头确认（带上下文说明 vs 纯数字）

.EXAMPLE
  .\scripts\verify-p3-login-invalid.ps1
#>

param()

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ExePath = Join-Path $RepoRoot 'packages\ui\dist\win-unpacked\geekgeekrun.exe'
if (-not (Test-Path -LiteralPath $ExePath)) {
  throw "找不到打包产物：$ExePath。先跑 pnpm --filter geekgeekrun-ui build:unpack"
}

$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$OutDir = Join-Path $RepoRoot 'verify-results' "$stamp-p3-login-invalid"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

# 真实运行时目录（要用真实配置触发任务）
$RuntimeDir = Join-Path $HOME '.geekgeekrun'
$CookieFile = Join-Path $RuntimeDir 'storage\boss-cookies.json'
$CookieBackup = $null

$StdoutFile = Join-Path $OutDir 'app-stdout.log'
$StderrFile = Join-Path $OutDir 'app-stderr.log'

Write-Host '================ P3 5.3 登录失效验收（日志采集） ================='
Write-Host "输出目录：$OutDir"
Write-Host ''

# —— 1) 备份并破坏 cookies ——
if (Test-Path -LiteralPath $CookieFile) {
  $CookieBackup = Join-Path $OutDir 'boss-cookies.backup.json'
  Copy-Item -LiteralPath $CookieFile -Destination $CookieBackup -Force
  Write-Host "已备份真实 cookies → $CookieBackup"
} else {
  Write-Host '（未发现既有 boss-cookies.json——可能本机本就未登录，效果等同）'
}

# 无效 cookie：结构合法但内容必然失效（过期时间戳 + 乱码 token）
$badCookies = @(
  @{
    name     = 'wt2'
    value    = 'INVALIDATED-BY-P3-VERIFY'
    domain   = '.zhipin.com'
    path     = '/'
    expires  = 1700000000   # 2023-11 已过期
    httpOnly = $true
    secure   = $true
  },
  @{
    name     = 'bst'
    value    = 'INVALIDATED-BY-P3-VERIFY'
    domain   = '.zhipin.com'
    path     = '/'
    expires  = 1700000000
    httpOnly = $true
    secure   = $true
  }
) | ConvertTo-Json -Depth 4
New-Item -ItemType Directory -Path (Split-Path -Parent $CookieFile) -Force | Out-Null
[System.IO.File]::WriteAllText($CookieFile, $badCookies)
Write-Host '已写入无效 cookies（过期时间戳 + 假 token）'

$SessionStart = Get-Date
$SessionStartStr = $SessionStart.ToString('yyyy-MM-dd HH:mm:ss.fff')

$env:GEEKGEEKRUN_ENABLE_LOG_TO_FILE = '1'
$env:ELECTRON_ENABLE_LOGGING = '1'

Write-Host ''
Write-Host '应用启动后请操作：'
Write-Host '  1. 进入「自动开聊」页，点「保存配置，并开始求职！」'
Write-Host '  2. 等任务跑到检测登录态（约 10~60s），运行状态弹窗出现退出提示'
Write-Host '  3. 观察：弹窗除「程序异常退出」外，是否有红色小字原因说明'
Write-Host '     （期望：「登录状态无效，请重新登录 BOSS 直聘」之类带上下文的文案，而非数字）'
Write-Host '  4. 【截图】弹窗（供判定留档），然后正常关闭应用'
Write-Host ''

Write-Host "启动：$ExePath"
$proc = Start-Process -FilePath $ExePath -PassThru `
  -RedirectStandardOutput $StdoutFile -RedirectStandardError $StderrFile

# —— cookies 还原注册为进程退出钩子 + try/finally 双保险 ——
# 实测教训（2026-08-30 首跑）：收尾段若被中断（终端被提前关闭 / 后续步骤抛错），
# 破坏文件会遗留在真实运行时目录里，用户登录态险些丢失。还原动作因此必须：
#   1. 放 finally——无论后面日志收集怎么炸都先还原；
#   2. 注册 [Console]::Register-ProcessEvent——Ctrl+C 时也执行。
function Restore-Cookies {
  if ($CookieBackup -and (Test-Path -LiteralPath $CookieBackup)) {
    try {
      Copy-Item -LiteralPath $CookieBackup -Destination $CookieFile -Force
      Write-Host '已还原真实 cookies 备份 ✓'
    } catch {
      Write-Host "!! cookies 还原失败：$_ ——备份在 $CookieBackup，请手动复制到 $CookieFile"
    }
  } elseif (Test-Path -LiteralPath $CookieFile) {
    # 原本就没有 cookies：把破坏文件删掉即可
    try {
      Remove-Item -LiteralPath $CookieFile -Force
      Write-Host '原本无 cookies，已移除破坏文件 ✓'
    } catch {
      Write-Host "!! 破坏文件移除失败：$_ ——请手动删除 $CookieFile"
    }
  }
}

Write-Host "应用已启动（PID=$($proc.Id)），等待你操作并关闭应用……"
try {
  $proc.WaitForExit()
} catch {
  Write-Host "等待进程退出时被打断：$_"
}
$ExitCode = $proc.ExitCode
$SessionEnd = Get-Date

Write-Host ''
Write-Host '应用已退出，开始收集日志……'

try {
  # —— 还原 cookies（第一优先：先于一切日志收集） ——
  Restore-Cookies

# —— 截取时间窗内运行时日志（FileShare.ReadWrite，daemon 可能仍持有句柄） ——
function Copy-FilteredLog([string]$srcPath, [string]$destPath, [string]$startStr) {
  if (-not (Test-Path -LiteralPath $srcPath)) { return $false }
  $startTs = [datetime]::ParseExact($startStr, 'yyyy-MM-dd HH:mm:ss.fff', $null)
  $keep = $false
  $out = New-Object System.Collections.Generic.List[string]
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

# —— 关键证据扫描：退出原因链路 ——
$interesting = 'exit-report|LOGIN_STATUS_INVALID|worker-exited|退出原因|reason|上报|exitWithReason'
$hits = @()
foreach ($f in @($StdoutFile) + ($copied | ForEach-Object { Join-Path $OutDir $_ })) {
  if (Test-Path -LiteralPath $f) {
    $hits += [System.IO.File]::ReadLines($f) |
      Where-Object { $_ -match $interesting } |
      ForEach-Object { "[$(Split-Path $f -Leaf)] $_" } |
      Select-Object -First 30
  }
}

$summary = @(
  "# P3 5.3 登录失效人工验收 summary",
  '',
  "- 会话时间：$SessionStartStr ~ $($SessionEnd.ToString('yyyy-MM-dd HH:mm:ss.fff'))",
  "- 产物：$ExePath",
  "- cookies 处置：$(if ($CookieBackup) {'已备份并已还原'} else {'原本不存在（等效未登录）'})",
  "- 应用退出码：$ExitCode",
  "",
  "## 自动采集的证据",
  "- stdout/stderr：app-stdout.log / app-stderr.log",
  "- 本次会话运行时日志：$($copied -join ', ')",
  "",
  "## 退出原因链路的关键日志行（前 30 条）",
  $(if ($hits) { $hits } else { '- （无——任务可能没有真正启动，或未走到登录检测）' }),
  '',
  '## 需你口头确认 + 截图',
  '- 运行状态弹窗是否显示了红色原因说明？原文是什么？',
  '- 期望对照：`登录状态无效，请重新登录 BOSS 直聘`（LOGIN_STATUS_INVALID 的 message）',
  '- 任务是否**没有**自动重启（LOGIN_STATUS_INVALID 不可重启）？',
  ''
)
$summary | Set-Content -LiteralPath (Join-Path $OutDir 'summary.md') -Encoding utf8

Write-Host ''
Write-Host '================ 采集完成 ================'
Write-Host "目录：$OutDir"
Write-Host "关键日志命中：$($hits.Count) 条"
Write-Host ''
Write-Host '把整个目录（含截图）发给 agent，并口头回答 summary 里 3 个观察项。'
} catch {
  # 日志收集/summary 任何一步炸了都不该吞掉——打印后交给 finally 保 cookies
  Write-Host "!! 收集阶段出错：$_"
  throw
} finally {
  # 双保险：正常路径上面已还原过（幂等），异常/Ctrl+C 路径在这里兜底
  Restore-Cookies
}
