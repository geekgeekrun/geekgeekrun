#Requires -Version 5.1
<#
.SYNOPSIS
  复跑 Playwright E2E，支持带 `|` 的 --grep 值。兼容 Win / macOS / Linux。

.DESCRIPTION
  PowerShell / cmd.exe 对命令行参数（含 | / & / 中文 / 引号）的二次解析在各种
  shim（Volta pnpm.exe / npm .cmd / corepack）下都出问题，最稳方式是：
    PowerShell 负责把参数与目标文件路径写进 JSON 文件（不含任何 `|`），
    再用一行干净的 `node.exe <runner>.mjs` 启动测试；
    runner.mjs 读 JSON，内部用 child_process.spawn(shell=false) 开
    playwright CLI —— shell=false 走 CreateProcessW/execve，argv 数组按字节
    原样交付，完全避开所有 shell 解析层。

  默认（不传参）：复跑上次 3 条失败用例（daemon-lifecycle × 2 + data-library × 1）。
  用 -All 跑全量；用 -Grep "foo|bar" 自定义。

.EXAMPLE
  .\scripts\rerun-e2e.ps1                       # 默认复跑 3 条
  .\scripts\rerun-e2e.ps1 -All                  # 全量 E2E
  .\scripts\rerun-e2e.ps1 -Grep 'owner 消失'    # 自定义模式
#>

param(
  # 单一参数集，不用 ParameterSetName（某些 PowerShell 版本对默认集解析有坑）。
  # 互斥逻辑用下面的 if 自己判断。
  [switch]$All,
  [string]$Grep = ''
)

$ErrorActionPreference = 'Stop'

if ($All -and $Grep -ne '') {
  throw '-All 与 -Grep 互斥，只能传其中一个。'
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$Label = 'rerun-e2e'
$OutDir = Join-Path $RepoRoot 'verify-results' "$stamp-$Label"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$LogFile = Join-Path $OutDir 'step-1-e2e.log'
$CfgFile = Join-Path $OutDir '_cfg.json'
$RunnerFile = Join-Path $OutDir '_runner.mjs'

# —— 1) 计算 grep 与 display ——
$GrepValue = ''
if ($All) {
  $Title = '全量 Playwright E2E'
} elseif ($Grep -ne '') {
  $Title = "Playwright E2E（自定义 --grep）"
  $GrepValue = $Grep
} else {
  # 默认：上次 3 条失败用例（daemon-lifecycle × 2 + data-library × 1）
  $defaultGrep = '守护进程会自己走|开聊记录：有数据时渲染表格行并显示分页总数'
  $Title = "Playwright E2E —— 复跑 3 条修复用例（--grep 含管道符）"
  $GrepValue = $defaultGrep
}

# 定位 @playwright/test CLI：仓库根 node_modules （workspace hoist）
$PlaywrightCli = Join-Path $RepoRoot 'node_modules\@playwright\test\cli.js'
if (-not (Test-Path -LiteralPath $PlaywrightCli)) {
  # 兜底：ui 包下的 node_modules（某些 strict hoisting）
  $PlaywrightCli = Join-Path $RepoRoot 'packages\ui\node_modules\@playwright\test\cli.js'
}
if (-not (Test-Path -LiteralPath $PlaywrightCli)) {
  throw "找不到 playwright CLI，请先 pnpm install。预期：node_modules/@playwright/test/cli.js"
}

# playwright test 的 argv。再强调：顺序是 [cli.js 路径（runner 自己加）, 'test', ...]
$PWArgs = New-Object System.Collections.Generic.List[string]
$PWArgs.Add('test')
if ($GrepValue -ne '') {
  $PWArgs.Add(('--grep={0}' -f $GrepValue))
}

$cfg = [ordered]@{
  title       = $Title
  grep        = $GrepValue
  pwCliPath   = $PlaywrightCli
  pwArgv      = [string[]]$PWArgs
  cwd         = $RepoRoot
  logFile     = $LogFile
  summaryFile = (Join-Path $OutDir 'summary.md')
}
$cfg | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $CfgFile -Encoding utf8

# —— 2) 写 runner.mjs：读 cfg JSON → spawn(..., shell=false) → 实时 tee 输出 ——
$RunnerSource = @'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, openSync, writeSync, closeSync } from 'node:fs'
import { basename, dirname } from 'node:path'

const cfg = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const { title, grep, pwCliPath, pwArgv, cwd, logFile, summaryFile } = cfg
const logFileName = basename(logFile)
const summaryDir = dirname(summaryFile)

function quote(s) { return /[\s|&;"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s }
const displayCmd = `node ${quote(pwCliPath)} ${pwArgv.map(quote).join(' ')}`

const header = [
  `# ${title}`,
  `- 时间：${new Date().toISOString()}`,
  `- cwd：${cwd}`,
  `- grep：${JSON.stringify(grep)}`,
  `- 命令：${displayCmd}`,
  '',
  `$ ${displayCmd}`,
  ''
].join('\n')
writeFileSync(logFile, header, 'utf8')
process.stdout.write(header.slice(-header.length + 1) + '\n')

const logFd = openSync(logFile, 'a')
function writeOut(buf) {
  const b = buf instanceof Buffer ? buf : Buffer.from(String(buf))
  try { process.stdout.write(b) } catch {}
  try { writeSync(logFd, b) } catch {}
}

let startedAt = Date.now()
const child = spawn(process.execPath, [pwCliPath, ...pwArgv], {
  cwd,
  env: process.env,
  shell: false,                 // 关键：绕开一切 shell
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
})
child.stdout.on('data', writeOut)
child.stderr.on('data', writeOut)
child.on('error', (err) => {
  writeOut(`\n[runner error] ${(err && err.stack) || err}\n`)
  finish(254)
})
child.on('close', (code) => finish(code ?? 255))

function finish(code) {
  const sec = ((Date.now() - startedAt) / 1000).toFixed(1)
  const tail = `\n[exit ${code}] 耗时 ${sec}s\n`
  writeOut(tail)
  try { closeSync(logFd) } catch {}
  const pass = code === 0
  const summary = [
    '# P4 修复后 E2E 复跑 summary',
    '',
    `- 时间：${new Date().toISOString()}`,
    `- 平台：${process.platform} / node ${process.version}`,
    `- grep：${JSON.stringify(grep)}`,
    `- 命令：\`${displayCmd}\``,
    `- 总耗时：${sec}s`,
    `- 总体判定：${pass ? '✅ PASS' : '❌ FAIL'}（exit=${code}）`,
    '',
    '| # | 步骤 | 状态 | 退出码 | 耗时 | 日志 |',
    '|---|------|------|--------|------|------|',
    `| 1 | e2e | ${pass ? '✅ PASS' : '❌ FAIL'} | ${code} | ${sec}s | ${logFileName} |`,
    '',
    '> 手工验收项（脚本无法覆盖，需人工确认）：',
    '> - P4 5.2：在打包产物（out/unpacked 里的 exe）中实际打开一次数据页，确认表格能加载',
    '> - P4 5.3：同时打开数据页与运行中的任务，确认界面不卡（WAL 下读不被写阻塞）',
    ''
  ].join('\n')
  writeFileSync(summaryFile, summary, 'utf8')
  process.stdout.write('\n===== SUMMARY =====\n')
  process.stdout.write(summary + '\n')
  process.stdout.write(`\n日志目录：${summaryDir}\n`)
  process.exit(code)
}
'@
Set-Content -LiteralPath $RunnerFile -Value $RunnerSource -Encoding utf8 -NoNewline

# —— 3) 干净调用：只传一个 JSON 文件路径，命令行里完全不含 | 或 & 等 ——
Write-Host "输出目录：$OutDir"
Write-Host "标题：$Title"
Write-Host "cfg：$CfgFile"
Write-Host "grep 值写在 cfg JSON 里（避免经 PowerShell/cmd 解析管道/控制符）"
Write-Host ''

$sw = [System.Diagnostics.Stopwatch]::StartNew()
& node $RunnerFile $CfgFile
$exitCode = $LASTEXITCODE
$sw.Stop()

exit $exitCode
