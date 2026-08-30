#!/usr/bin/env node
/**
 * P2 / P4 真实终端验收一键脚本（在真实终端运行，非 TRAE 沙盒）。
 *
 * 用法：
 *   node scripts/verify-p2-p4.mjs                 # 全部步骤，遇失败即停
 *   node scripts/verify-p2-p4.mjs --skip=unit     # 跳过某些步骤
 *   node scripts/verify-p2-p4.mjs --only=integration
 *
 * 步骤（对应 openspec tasks）：
 *   install       pnpm install（失败自动 pnpm store prune 后重装一次）
 *   integration   P2 8.1 —— 4 组集成 / 准集成测试（singleton / process-tree / ownership / exit-reason）
 *   unit          P4 5.1 前置 —— 全量单测（含 better-sqlite3 rebuild）
 *   build         P2 8.2 / P4 3.5 前置 —— geekgeekrun-ui build:unpack
 *   e2e           P2 8.2 / P4 3.5 —— 全量 Playwright E2E
 *
 * 每步完整输出写入 verify-results/<时间戳>/step-<n>-<id>.log，
 * 结束时写 summary.md + summary.json 并打印路径。
 * 跑完把整个 verify-results/ 目录（或 summary.md + 各 step 日志）交给 AI 判定成败。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
const OUT_DIR = path.join(ROOT, 'verify-results', stamp)
fs.mkdirSync(OUT_DIR, { recursive: true })

// —— 参数：--only=a,b / --skip=a,b ——
let only = null
const skip = new Set()
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith('--only=')) only = new Set(arg.slice(7).split(',').filter(Boolean))
  else if (arg.startsWith('--skip=')) skip = new Set(arg.slice(7).split(',').filter(Boolean))
}

/**
 * 跑一条命令：输出同时落到日志文件与控制台，返回退出码。
 * shell:true 以兼容 Windows 的 pnpm.cmd。
 */
function run(command, logFile) {
  return new Promise((resolve) => {
    const startMs = Date.now()
    append(logFile, `$ ${command}\n`)
    const child = spawn(command, {
      shell: true,
      cwd: ROOT,
      env: { ...process.env, FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const onChunk = (buf) => {
      const text = buf.toString()
      process.stdout.write(text)
      fs.appendFileSync(logFile, text)
    }
    child.stdout.on('data', onChunk)
    child.stderr.on('data', onChunk)
    child.on('error', (err) => {
      append(logFile, `\n[spawn error] ${err.message}\n`)
      resolve(-1)
    })
    child.on('close', (code) => {
      const sec = ((Date.now() - startMs) / 1000).toFixed(1)
      append(logFile, `\n[exit ${code}] 耗时 ${sec}s\n`)
      resolve(code ?? -1)
    })
  })
}

function append(file, text) {
  fs.appendFileSync(file, text)
  if (text.startsWith('$ ') || text.startsWith('[exit') || text.startsWith('[spawn')) {
    process.stdout.write(text)
  }
}

const INTEGRATION_FILES = [
  'packages/daemon/src/runtime/singleton.integration.test.ts',
  'packages/pm/process-tree.integration.test.js',
  'packages/pm/ownership.integration.test.js',
  'packages/pm/exit-reason.integration.test.js'
].join(' ')

// 每步是一个 async (logFile) => exitCode；特殊逻辑（如 install 的重试）写在里面。
const STEPS = [
  {
    id: 'install',
    title: '安装依赖（P2 8.1 前置；失败自动 store prune 重装）',
    async run(log) {
      let code = await run('pnpm install', log)
      if (code !== 0) {
        append(log, '\n首次安装失败，尝试 pnpm store prune 后重装……\n')
        await run('pnpm store prune', log)
        code = await run('pnpm install', log)
      }
      return code
    }
  },
  {
    id: 'integration',
    title: 'P2 8.1 —— 4 组集成 / 准集成测试',
    run: (log) => run(`pnpm vitest run ${INTEGRATION_FILES}`, log)
  },
  {
    id: 'unit',
    title: '全量单测（P4 5.1 前置，含 better-sqlite3 rebuild）',
    run: (log) => run('pnpm test:unit', log)
  },
  {
    id: 'build',
    title: 'UI 打包（P2 8.2 / P4 3.5 前置）：build:unpack',
    run: (log) => run('pnpm --filter geekgeekrun-ui build:unpack', log)
  },
  {
    id: 'e2e',
    title: '全量 Playwright E2E（P2 8.2 / P4 3.5）',
    run: (log) => run('pnpm test:e2e', log)
  }
]

const results = []
let failed = false

console.log(`验收输出目录：${OUT_DIR}\n`)

for (const [index, step] of STEPS.entries()) {
  const enabled = (only ? only.has(step.id) : !skip.has(step.id))
  const logFile = path.join(OUT_DIR, `step-${index + 1}-${step.id}.log`)
  if (!enabled) {
    results.push({ ...step, status: 'SKIPPED', exitCode: null, seconds: 0, log: null })
    console.log(`== [${index + 1}/${STEPS.length}] ${step.id} SKIPPED`)
    continue
  }
  if (failed) {
    results.push({ ...step, status: 'SKIPPED(前序失败)', exitCode: null, seconds: 0, log: null })
    console.log(`== [${index + 1}/${STEPS.length}] ${step.id} SKIPPED（前序步骤已失败）`)
    continue
  }
  console.log(`\n===== [${index + 1}/${STEPS.length}] ${step.id}：${step.title} =====\n`)
  const startMs = Date.now()
  const exitCode = await step.run(logFile)
  const seconds = ((Date.now() - startMs) / 1000).toFixed(1)
  const ok = exitCode === 0
  if (!ok) failed = true
  results.push({
    id: step.id,
    title: step.title,
    status: ok ? 'PASS' : 'FAIL',
    exitCode,
    seconds,
    log: path.basename(logFile)
  })
}

// —— summary.json / summary.md ——
const totalSec = results.reduce((acc, r) => acc + Number(r.seconds || 0), 0).toFixed(1)
const allPass = results.every((r) => r.status === 'PASS' || r.status.startsWith('SKIPPED'))
fs.writeFileSync(
  path.join(OUT_DIR, 'summary.json'),
  JSON.stringify({ stamp, allPass, totalSeconds: totalSec, results }, null, 2)
)

const lines = [
  `# P2 / P4 真实终端验收 summary`,
  ``,
  `- 时间：${stamp}`,
  `- 平台：${process.platform} / node ${process.version}`,
  `- 总耗时：${totalSec}s`,
  `- 总体判定：${allPass ? '✅ ALL PASS' : '❌ FAILED（见 FAIL 行）'}`,
  ``,
  `| # | 步骤 | 状态 | 退出码 | 耗时 | 日志 |`,
  `|---|------|------|--------|------|------|`,
  ...results.map(
    (r, i) =>
      `| ${i + 1} | ${r.id} | ${r.status} | ${r.exitCode ?? '-'} | ${r.seconds}s | ${r.log ?? '-'} |`
  ),
  ``,
  `> 手工验收项（脚本无法覆盖，需人工确认）：`,
  `> - P4 5.2：在打包产物（out/unpacked 里的 exe）中实际打开一次数据页，确认表格能加载`,
  `> - P4 5.3：同时打开数据页与运行中的任务，确认界面不卡（WAL 下读不被写阻塞）`,
  ``
]
fs.writeFileSync(path.join(OUT_DIR, 'summary.md'), lines.join('\n'))

console.log(`\n===== SUMMARY =====`)
console.log(lines.join('\n'))
console.log(`日志目录：${OUT_DIR}`)
process.exitCode = allPass ? 0 : 1
