#!/usr/bin/env node
/**
 * typecheck 棘轮 —— 允许历史欠账存在，但不允许它变多。
 *
 * 为什么不是「typecheck 必须全绿」：`pnpm --filter geekgeekrun-ui typecheck` 目前有
 * 131 个类型错误，且经核对是**历史遗留**（tsconfig 自 c4ebdb0 起未改，其中 8 个
 * 报错文件与 c4ebdb0 逐字相同）。要求一次清零会把这条门槛无限期挡在门外，
 * 结果就是它继续不进 CI —— 而「不进 CI」正是 D10（一个语法错误活了 13 个提交）
 * 的根因。棘轮是折中：欠账可以留，但今天不能比昨天多。
 *
 * 用法：
 *   node scripts/verify-typecheck-ratchet.mjs           # 校验
 *   node scripts/verify-typecheck-ratchet.mjs --update  # 修好一批后下调基线
 *
 * 退出码：0 = 未超基线；1 = 超了；2 = 脚本自身异常
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE_FILE = path.join(ROOT, 'scripts', 'typecheck-baseline.json')
const UPDATE = process.argv.includes('--update')

const result = spawnSync(
  'pnpm',
  ['--filter', 'geekgeekrun-ui', 'typecheck'],
  { cwd: ROOT, encoding: 'utf-8', shell: process.platform === 'win32' }
)
const output = `${result.stdout ?? ''}${result.stderr ?? ''}`

// 语法错误（TS1xxx）与类型错误分开计：语法错误意味着文件根本不能编译，
// 它**一个都不许有**——D10 就是这么漏过去的，棘轮对它不打折。
const allErrors = output.match(/error TS\d+:/g) ?? []
const syntaxErrors = output.match(/error TS1\d{3}:/g) ?? []
const total = allErrors.length

console.log('')
console.log('🔍 typecheck 棘轮')
console.log(`   当前错误数：${total}（其中语法错误 ${syntaxErrors.length}）`)

if (syntaxErrors.length > 0) {
  console.log('')
  console.log('❌ 存在**语法错误**——文件无法编译，构建必然失败。棘轮对这类错误零容忍。')
  for (const line of output.split('\n').filter((l) => /error TS1\d{3}:/.test(l))) {
    console.log(`   ${line.trim()}`)
  }
  console.log('')
  process.exit(1)
}

let baseline = null
if (fs.existsSync(BASELINE_FILE)) {
  baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf-8')).maxErrors
}

if (UPDATE || baseline === null) {
  fs.writeFileSync(
    BASELINE_FILE,
    JSON.stringify(
      {
        maxErrors: total,
        note:
          '历史遗留的类型错误上限。只许降不许升；修好一批后跑 ' +
          '`pnpm verify:typecheck-ratchet --update` 下调。目标是最终归零并把本棘轮换成硬门槛。',
        updatedAt: new Date().toISOString().slice(0, 10)
      },
      null,
      2
    ) + '\n'
  )
  console.log(`   基线已${baseline === null ? '建立' : '更新'}为 ${total}`)
  console.log('')
  process.exit(0)
}

console.log(`   基线：${baseline}`)
console.log('')

if (total > baseline) {
  console.log(`❌ 类型错误增加了 ${total - baseline} 个（${baseline} → ${total}）。`)
  console.log('   历史欠账可以留着，但不要往上加。修掉新增的那几个，或说明理由后')
  console.log('   跑 `pnpm verify:typecheck-ratchet --update` 上调基线。')
  console.log('')
  process.exit(1)
}

if (total < baseline) {
  console.log(`✅ 比基线少了 ${baseline - total} 个。跑 \`pnpm verify:typecheck-ratchet --update\` 把基线锁到 ${total}。`)
} else {
  console.log('✅ 未超基线')
}
console.log('')
process.exit(0)
