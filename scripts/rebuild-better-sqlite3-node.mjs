// 把 better-sqlite3 原生二进制重建为 **Node ABI**（node-vXXX）。
// better-sqlite3@12 非 N-API，Electron 与 Node 需要各自 ABI 的二进制；UI 构建会把它
// 装成 Electron ABI，运行 CLI(`pnpm start`) / vitest 前需切回 node ABI。
// 用 prebuild-install --force 强制按当前 Node 运行时重新拉取预编译产物（跨平台可靠，
// 无需本机编译工具链）。
import childProcess from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const betterSqlite3Dir = path.dirname(require.resolve('better-sqlite3/package.json'))

const result = childProcess.spawnSync('npx prebuild-install --force', {
  cwd: betterSqlite3Dir,
  stdio: ['inherit', 'inherit', 'inherit'],
  shell: true
})
if (result.error) {
  throw result.error
}
process.exit(result.status ?? 0)
