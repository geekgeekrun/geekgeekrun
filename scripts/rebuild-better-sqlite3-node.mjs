// 把 better-sqlite3 原生二进制重建为 **Node ABI**（node-vXXX）。
// better-sqlite3@12 非 N-API，Electron 与 Node 需要各自 ABI 的二进制；UI 构建会把它
// 装成 Electron ABI，运行 CLI(`pnpm start`) / vitest 前需切回 node ABI。
//
// 本脚本**先探测再决定**：当前二进制已能在这个 Node 下加载时直接跳过，不触网。
// 这既让离线环境可跑（`unit-testing` 的 requirement 明确要求测试运行不依赖网络），
// 也避免每次 `pnpm test:unit` 都白下一遍。
import childProcess from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const betterSqlite3Dir = path.dirname(require.resolve('better-sqlite3/package.json'))
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

/**
 * 目标运行时 —— 要为**哪个 Node** 准备二进制。
 *
 * 答案是 `process.execPath`：本脚本与随后的 vitest 由**同一条命令链**拉起
 * （`pnpm test:unit` = 本脚本 && vitest），因此跑本脚本的 node 就是跑测试的 node。
 *
 * 这一点值得写下来，因为它并不显然：本仓库里 `pnpm` 自身跑在 v24 上，而
 * `volta` 在 package.json 里钉的是 20.16.0，直接在仓库根敲 `node` 得到的是后者。
 * 于是「用哪个 node 当目标」有两个看似都合理的答案，选错的表现是：前置步骤
 * 报告成功，vitest 却在加载原生模块时报 ABI 不匹配。
 *
 * 判据只有一个 —— **谁将要加载这个二进制**。是同一条命令链里的 node，不是
 * package.json 里写着的那个。
 */
const pinnedNode = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'))?.volta?.node
  } catch {
    return undefined
  }
})()
if (pinnedNode && !process.version.includes(pinnedNode)) {
  console.log(
    `[rebuild:better-sqlite3:node] 提示：本脚本跑在 ${process.version}，而 package.json 的 ` +
      `volta.node 钉的是 v${pinnedNode}。二进制将按**前者**准备——同一条命令链里的 ` +
      `vitest 用的就是它。`
  )
}
const targetNode = { execPath: process.execPath, source: process.version }

/**
 * 探测当前二进制能否在这个 Node 下加载。
 *
 * 注意**不能**用 `require('better-sqlite3')` 当探针：better-sqlite3 的原生绑定是在
 * `new Database()` 里才 dlopen 的，只 require 不会触发加载，ABI 不匹配也照样成功——
 * 那是个会给出错误结论的探针。必须真的构造一个内存库。
 *
 * 放在**子进程**里：加载原生模块会污染当前进程，且失败时抛的是不可恢复的错误；
 * 子进程的退出码是干净的布尔信号，stderr 还能拿来解析 ABI 版本号。
 */
function probeNodeAbi() {
  const result = childProcess.spawnSync(
    targetNode.execPath,
    ['-e', `new (require(${JSON.stringify(betterSqlite3Dir)}))(':memory:')`],
    { encoding: 'utf-8' }
  )
  if (result.status === 0) {
    return { ok: true }
  }
  const stderr = result.stderr ?? ''
  const versions = [...stderr.matchAll(/NODE_MODULE_VERSION (\d+)/g)].map((it) => it[1])
  return { ok: false, actual: versions[0] ?? null, expected: versions[1] ?? null, stderr }
}

/**
 * 解析 prebuild-install 的**真实入口**并用当前 Node 执行。
 *
 * 不走 `npx prebuild-install`：它的解析结果取决于 cwd 下的 `node_modules/.bin`，
 * 而那里可能躺着一份损坏的旧拷贝（本仓库就有过一份 2023 年的 `bin.js` 拷贝，
 * 它的 `require('./rc')` 在 `.bin` 目录下解析不到，整个步骤以 MODULE_NOT_FOUND 崩掉，
 * 报错栈里看不出真正原因）。
 *
 * 用 `process.execPath` 执行还保证重建用的是**当前这个 Node**——ABI 跟 Node 版本走，
 * 让 npx 挑中另一个版本会重建出同样不能用的二进制。
 */
function resolvePrebuildInstallEntry() {
  const pkgJsonPath = require.resolve('prebuild-install/package.json')
  const pkgDir = path.dirname(pkgJsonPath)
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'))
  const binField = pkg.bin
  const relative =
    typeof binField === 'string' ? binField : (binField?.['prebuild-install'] ?? 'bin.js')
  return path.join(pkgDir, relative)
}

const before = probeNodeAbi()
if (before.ok) {
  console.log('[rebuild:better-sqlite3:node] 当前二进制已是 node ABI，跳过重建（未触网）')
  process.exit(0)
}

console.log(
  `[rebuild:better-sqlite3:node] ABI 不匹配（二进制 ${before.actual ?? '?'}，当前 Node 需要 ${
    before.expected ?? '?'
  }），开始重建…`
)

const result = childProcess.spawnSync(
  targetNode.execPath,
  [resolvePrebuildInstallEntry(), '--force'],
  { cwd: betterSqlite3Dir, stdio: ['inherit', 'inherit', 'inherit'] }
)
if (result.error) {
  throw result.error
}

const after = probeNodeAbi()
if (after.ok) {
  process.exit(0)
}

console.error(
  [
    '',
    '[rebuild:better-sqlite3:node] 重建后仍无法在当前 Node 下加载。',
    `  二进制 ABI: NODE_MODULE_VERSION ${after.actual ?? '?'}`,
    `  目标 Node : NODE_MODULE_VERSION ${after.expected ?? '?'}  (${targetNode.source}: ${targetNode.execPath})`,
    '',
    '  可能的出路：',
    '    1) 联网后重试 —— prebuild-install 需要下载对应 ABI 的预编译产物；',
    '    2) 若只想跑 Electron 侧（pnpm dev / build / E2E），无需本步骤：',
    '       跑一次 UI 构建即可把它切回 Electron ABI；',
    '    3) 有本机编译工具链时可 `pnpm rebuild better-sqlite3` 从源码编译。',
    ''
  ].join('\n')
)
// 注意不能用 prebuild-install 的退出码：它下载失败时只 warn 并以 0 退出，
// 照抄会让整个前置步骤「成功」而把一个不可用的二进制留给测试。
// 判据只有一个 —— 探针过没过。
process.exit(result.status || 1)
