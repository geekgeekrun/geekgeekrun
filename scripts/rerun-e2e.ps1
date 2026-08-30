<#
.SYNOPSIS
  真实终端里重跑 P4 修复后的 E2E，每一步输出 + 退出码落盘到 verify-results/。
  对应当前阶段的验收：daemon-lifecycle × 2 + data-library 有数据行 × 1。

.DESCRIPTION
  - 不传任何参数：默认跑 `test:e2e --grep 守护进程会自己走|开聊记录：有数据时渲染表格行并显示分页总数`
  - -Grep '' 或 -All：跑全量 E2E（约 6 分钟）
  - -Grep '<pattern>'：跑任意自定义 grep

  日志写入 verify-results/<时间戳>[-rerun-e2e]/，包含 step 日志 + summary.md/json。
  跑完把目录交给 AI 判定即可，不需要自己看日志。

.EXAMPLE
  # 复跑上一轮 3 条失败用例（约 4-5 分钟）
  .\scripts\rerun-e2e.ps1

  # 全量 E2E
  .\scripts\rerun-e2e.ps1 -All

  # 自定义模式
  .\scripts\rerun-e2e.ps1 -Grep 'owner 消失'
#>
[CmdletBinding(DefaultParameterSetName = 'Default')]
param(
  [Parameter(ParameterSetName = 'Grep')]
  [string]$Grep,

  [Parameter(ParameterSetName = 'All')]
  [switch]$All,

  [string]$Label = 'rerun-e2e'
)

$ErrorActionPreference = 'Stop'

# —— 路径与时间戳 ——
$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot 'pnpm-lock.yaml'))) {
  throw "找不到仓库根：期望 $RepoRoot 下存在 pnpm-lock.yaml。请从项目目录执行脚本。"
}
Set-Location -LiteralPath $RepoRoot

$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$OutDir = Join-Path $RepoRoot 'verify-results' "$stamp-$Label"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

$LogFile = Join-Path $OutDir 'step-1-e2e.log'

# —— 参数：计算最终传给 playwright test --grep 的值 ——
#
# Windows 经典坑：`pnpm` 是 pnpm.cmd，经 cmd.exe 二次展开命令行。
# 即便 PowerShell 这边用引号包好，遇到 `|` / `&` / `>` 等 cmd 控制符仍然会
# 在 pnpm.cmd 的命令行展开阶段被当管道/重定向，报“不是内部或外部命令”。
#
# 最稳做法：不用 PowerShell 的原生外部参数绑定（& pnpm ...），直接用
# `cmd /c "..."` 跑，并在 cmd 的引号规则里把整条命令放在一对外层双引号
# 内部（含 `|` 的那层用双引号包起来），再把整个字符串用单引号作为 PowerShell
# 字面量交付给 cmd.exe。
function Build-CmdLine([string]$grepValue) {
  if ($grepValue -eq '') {
    # 全量：没有 --grep
    return 'pnpm test:e2e'
  }
  # 把 grep 值整个包在 cmd 层的双引号里，对 cmd 而言 | 在引号内是普通字符。
  # 这里拼出来：pnpm test:e2e -- "--grep=""守护|开聊|..."""
  # 但 cmd 的引号转义是“重复双引号”，所以要把 grep 值里内嵌的双引号
  # （一般没有）加倍一下，外面再包一对。
  $escaped = $grepValue -replace '"', '""'
  return "pnpm test:e2e -- --grep=`"$escaped`""
}

$GrepValue = ''
if ($All) {
  $Title = '全量 Playwright E2E'
} elseif ($PSCmdlet.ParameterSetName -eq 'Grep' -and $Grep -ne '') {
  $Title = "Playwright E2E（--grep $Grep）"
  $GrepValue = $Grep
} else {
  # 默认：上次验收失败的 3 条用例（daemon-lifecycle 2 条 + data-library 1 条）
  $defaultGrep = '守护进程会自己走|开聊记录：有数据时渲染表格行并显示分页总数'
  $Title = "Playwright E2E —— 复跑 3 条修复用例（--grep $defaultGrep）"
  $GrepValue = $defaultGrep
}
$InnerCmd = Build-CmdLine $GrepValue
# cmd /c 的规则：如果第一个非空字符是引号，cmd 会剥掉首尾各一双引号——
# 为防 grep 内嵌引号打乱这层，我们给整个 innerCmd 再包一对双引号，
# PowerShell 这边用单引号字面量，避免 $ 插值。
$CmdLine = 'cmd /c "' + $InnerCmd.Replace('"', '""') + '"'

Write-Host "输出目录：$OutDir"
Write-Host "标题：$Title"
Write-Host "日志：$LogFile"
Write-Host ''

# —— 执行：完整输出同时写控制台与日志文件 ——
$sw = [System.Diagnostics.Stopwatch]::StartNew()
"`$ $CmdLine" | Out-File -LiteralPath $LogFile -Encoding utf8
Write-Host "实际命令：$CmdLine"
Write-Host ''

# 用 cmd /c 执行，避免 PowerShell 外部参数绑定把含 `|`/`"` 的值传错给 pnpm.cmd。
# 输出（stdout+stderr）同时走控制台 + Tee 落日志。
& cmd /c $InnerCmd 2>&1 |
  Tee-Object -FilePath $LogFile -Append

$exitCode = $LASTEXITCODE
$sw.Stop()
$sec = [math]::Round($sw.Elapsed.TotalSeconds, 1)
"`n[exit $exitCode] 耗时 ${sec}s" | Out-File -LiteralPath $LogFile -Append -Encoding utf8

# —— summary ——
$status = if ($exitCode -eq 0) { 'PASS' } else { 'FAIL' }
$summaryObj = [ordered]@{
  stamp       = $stamp
  allPass     = ($exitCode -eq 0)
  totalSeconds= $sec
  title       = $Title
  results     = @(
    [ordered]@{
      id        = 'e2e'
      title     = $Title
      status    = $status
      exitCode  = $exitCode
      seconds   = $sec
      log       = Split-Path -Leaf $LogFile
    }
  )
}
$summaryJson = $summaryObj | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText(
  (Join-Path $OutDir 'summary.json'),
  $summaryJson,
  [System.Text.UTF8Encoding]::new($false)
)

$manualBlock = @'
> 手工验收项（脚本无法覆盖，需人工确认）：
> - P4 5.2：在打包产物（out/unpacked 里的 exe）中实际打开一次数据页，确认表格能加载
> - P4 5.3：同时打开数据页与运行中的任务，确认界面不卡（WAL 下读不被写阻塞）
'@

$summaryMd = @"
# P4 修复后 E2E 复跑 summary

- 时间：$stamp
- 平台：win / powershell `$PSVersionTable.PSVersion = $($PSVersionTable.PSVersion)`
- 命令：`pnpm test:e2e -- $($GrepArg -join ' ')`
- 总耗时：${sec}s
- 总体判定：$(if ($exitCode -eq 0) { '✅ ALL PASS' } else { '❌ FAILED（见 FAIL 行）' })

| # | 步骤 | 状态 | 退出码 | 耗时 | 日志 |
|---|------|------|--------|------|------|
| 1 | e2e | $status | $exitCode | ${sec}s | $(Split-Path -Leaf $LogFile) |

$manualBlock
"@
[System.IO.File]::WriteAllText(
  (Join-Path $OutDir 'summary.md'),
  $summaryMd,
  [System.Text.UTF8Encoding]::new($false)
)

Write-Host ''
Write-Host '===== SUMMARY ====='
Write-Host $summaryMd
Write-Host ''
Write-Host "日志目录：$OutDir"
exit $exitCode
