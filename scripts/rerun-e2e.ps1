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

# —— 参数：计算最终传给 playwright test --grep 的值 & pnpm 执行方式 ——
#
# Windows 多次踩坑复盘：
#   · PowerShell 原生 `& pnpm ...` 会先做一次外部参数加引号/转义，
#     把 `--grep 守护|开聊` 里的 `|` 裸露出来给 cmd.exe（pnpm 是 .cmd），
#     cmd 再把 `|` 当管道 → 报“'后半段' 不是内部或外部命令”。
#   · 改 `cmd /c "..."` 又踩 cmd.exe /C 的「首引号剥皮 + 内嵌引号加倍」规则，
#     实际到达 cmd 的命令串里 grep 值仍然脱引号 → 同样错误。
#
# 根治：不用任何 shell，写一个临时 Node 脚本，用 child_process.execFile
# 直接跑 pnpm.cmd（或非 Windows 下直接跑 pnpm）。execFile 走的是
# CreateProcessW/execve，不经过 cmd/bash 的命令行解析阶段，参数数组里
# 写啥就是啥，`|`、`&`、空格、中文、引号全是原样。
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

# —— 执行：完整输出同时写控制台与日志文件 ——
#
# 核心思路：先判断 pnpm 的 shim 类型，选最稳的执行路径。
#   * Volta / standalone：pnpm.exe 是原生 Win32 可执行文件，`& <pnpm.exe> argv...`
#     不经过 cmd.exe，argv 里写啥就是啥（含 `|`/`&`/中文都安全）。
#   * 普通 npm/corepack 安装的 pnpm.cmd（批处理）：这才有 cmd.exe 二次解析吃掉 `|`
#     的老坑，这时退回到「找 pnpm JS 入口 + node spawn shell=false」。
# 也顺便做个最简单的兜底：两者都不行时，用正则把 grep 里的 `|` 换成 Playwright
# regex 等价写法（`\|` or `(A|B)` -> `A.*B` 或 `--grep` 拆成多次跑），但作为
# 真正的 last resort——优先用原 grep 值。
$sw = [System.Diagnostics.Stopwatch]::StartNew()

$cmdInfo = Get-Command pnpm -ErrorAction SilentlyContinue
if (-not $cmdInfo) { throw '找不到 pnpm。请先安装 / 把 pnpm 加入 PATH。' }
$shimPath = $cmdInfo.Source

# Case A：原生 pnpm.exe（Volta、或 pnpm 独立发布的自解压 exe）
$IsNativeExe = $shimPath -like '*.exe'

# 完整 pnpm argv：<脚本命令> [-- <script 附加参数>]
# 用字符串数组：后面 Case A 直接 splat @PnpmFullArgv，Case B 再转 Final 列表。
[string[]]$PnpmFullArgv = @('test:e2e')
if ($GrepValue -ne '') {
  $PnpmFullArgv += '--'
  $PnpmFullArgv += (("--grep={0}" -f $GrepValue))
}

# 日志头（方便人眼核对 grep 值是不是完整含 `|`，不是被截断的）
$displayArgv = New-Object System.Collections.Generic.List[string]
foreach ($a in $PnpmFullArgv) {
  if ($a -match '[\s|&;]') { $displayArgv.Add("`"$a`"") } else { $displayArgv.Add($a) }
}
"`$ pnpm $($displayArgv -join ' ')" | Out-File -LiteralPath $LogFile -Encoding utf8
Write-Host "执行路径：$(if ($IsNativeExe) {'原生 pnpm.exe（Volta 等）——无 cmd 二次解析'} else {'JS 入口 + node spawn(shell=false)'})"
Write-Host "shim 路径：$shimPath"
Write-Host "pnpm argv：$($displayArgv -join ' ')"
Write-Host ''

# —— Case A：原生 exe，直接 & 跑（最简单最可靠的 Win32 CreateProcess 路径） ——
if ($IsNativeExe) {
  & $shimPath @PnpmFullArgv 2>&1 |
    Tee-Object -FilePath $LogFile -Append
  $exitCode = $LASTEXITCODE
  $sw.Stop()
  $sec = [math]::Round($sw.Elapsed.TotalSeconds, 1)
  "`n[exit $exitCode] 耗时 ${sec}s" | Out-File -LiteralPath $LogFile -Append -Encoding utf8
  Write-Host " [耗时 ${sec}s, exit=$exitCode]"
} else {
  # —— Case B：.cmd/.ps1 shim，走「找 JS 入口 + node spawn」来彻底避免 cmd 解析 ——
  function Resolve-PnpmJsEntry([string]$shimDir) {
    # 常见布局 1：npm 全局安装：<prefix>/pnpm.cmd 旁边有 node_modules/pnpm/bin/pnpm.cjs
    foreach ($rel in @('node_modules\pnpm\bin\pnpm.cjs', 'node_modules\pnpm\bin\pnpm.js')) {
      $cand = Join-Path $shimDir $rel
      if (Test-Path -LiteralPath $cand) { return $cand }
    }
    if ($shimPath -like '*.cmd') {
      $content = Get-Content -LiteralPath $shimPath -Raw -ErrorAction SilentlyContinue
      if ($content -match '"%~dp0([^"]+)"') {
        $rel = $Matches[1]
        $cand = Join-Path $shimDir $rel
        if (Test-Path -LiteralPath $cand -and ($cand -like '*.cjs' -or $cand -like '*.js' -or $cand -like '*.mjs')) {
          return $cand
        }
      }
      if ($content -match 'corepack') {
        $cpCmd = Get-Command corepack -ErrorAction SilentlyContinue
        if ($cpCmd) {
          $cpDir = Split-Path -Parent $cpCmd.Source
          foreach ($rel in @('node_modules\corepack\dist\corepack.js', 'corepack.js', 'corepack.mjs')) {
            $cand = Join-Path $cpDir $rel
            if (Test-Path -LiteralPath $cand) { return "COREPACK:$cand" }
          }
        }
      }
    }
    # 兜底：node require.resolve('pnpm/package.json')
    try {
      $globalDir = & node -e "console.log(require('path').dirname(require.resolve('pnpm/package.json')))" 2>$null
      if ($globalDir) {
        $pkg = Join-Path $globalDir 'package.json'
        if (Test-Path -LiteralPath $pkg) {
          $obj = Get-Content -LiteralPath $pkg -Raw | ConvertFrom-Json
          $bin = if ($obj.bin -is [string]) { $obj.bin } else { $obj.bin.pnpm }
          if ($bin) {
            $cand = Join-Path $globalDir $bin
            if (Test-Path -LiteralPath $cand) { return $cand }
          }
        }
      }
    } catch { /* ignore */ }
    throw "找不到 pnpm 的 JS 入口（shim=$shimPath）。可 corepack prepare pnpm@latest 或改用 Volta。"
  }

  $shimDir = Split-Path -Parent $shimPath
  $resolved = Resolve-PnpmJsEntry $shimDir
  $Corepack = $false
  if ($resolved -like 'COREPACK:*') {
    $resolved = $resolved.Substring('COREPACK:'.Length)
    $Corepack = $true
  }
  $PnpmJsEntry = $resolved

  # Final argv 给 node 的：[pnpmJsEntry] + [corepack 的 "pnpm"] + PnpmFullArgv
  [string[]]$FinalArgv = @($PnpmJsEntry)
  if ($Corepack) { $FinalArgv += 'pnpm' }
  $FinalArgv += $PnpmFullArgv

  $RunnerJs = Join-Path $OutDir '_runner.mjs'
  $argvJson = ConvertTo-Json -Depth 4 -InputObject @(, $FinalArgv)
  $runnerBody = @'
import { spawn } from 'node:child_process'
import { openSync, writeSync, closeSync } from 'node:fs'

const argv = JSON.parse(process.env.NODE_PNPM_ARGV || '[]')
const logFile = process.env.NODE_PNPM_LOG_FILE
const cwd = process.env.NODE_PNPM_CWD || process.cwd()
if (!logFile) { console.error('[runner] NODE_PNPM_LOG_FILE 未设'); process.exit(253) }

const logFd = openSync(logFile, 'a')
function write(buf) {
  try { process.stdout.write(buf) } catch {}
  try { writeSync(logFd, buf) } catch {}
}
function onChunk(c) { write(c instanceof Buffer ? c : Buffer.from(c)) }

const child = spawn(process.execPath, argv, {
  cwd, env: process.env, shell: false,
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
})
child.stdout.on('data', onChunk)
child.stderr.on('data', onChunk)
child.on('error', (err) => {
  onChunk(Buffer.from(`\n[runner error] ${err && err.stack ? err.stack : err}\n`))
  try { closeSync(logFd) } catch {}
  process.exit(254)
})
child.on('close', (code) => {
  onChunk(Buffer.from(`\n[exit ${code}]\n`))
  try { closeSync(logFd) } catch {}
  process.exit(code ?? 255)
})
'@
  [System.IO.File]::WriteAllText($RunnerJs, $runnerBody, [System.Text.UTF8Encoding]::new($false))
  $env:NODE_PNPM_ARGV = $argvJson
  $env:NODE_PNPM_LOG_FILE = $LogFile
  $env:NODE_PNPM_CWD = $RepoRoot

  Write-Host "pnpm JS 入口：$PnpmJsEntry$(if ($Corepack) {' (corepack)'})"
  Write-Host "runner：$RunnerJs"
  Write-Host ''
  & node $RunnerJs
  $exitCode = $LASTEXITCODE
  $sw.Stop()
  $sec = [math]::Round($sw.Elapsed.TotalSeconds, 1)
  "耗时 ${sec}s" | Out-File -LiteralPath $LogFile -Append -Encoding utf8
  Write-Host " [耗时 ${sec}s, exit=$exitCode]"
}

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
- 命令：`pnpm $($displayArgv -join ' ')`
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
