import childProcess from 'node:child_process'
import path from 'node:path'
import url from 'node:url'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
const sqlitePluginDirPath = path.join(__dirname, '../../../sqlite-plugin')
const uiDirPath = path.join(__dirname, '../..')

function run(command, cwd, { tolerant = false } = {}) {
  const result = childProcess.spawnSync(command, {
    cwd,
    stdio: ['inherit', 'inherit', 'inherit'],
    shell: true
  })
  if (result.error) {
    throw result.error
  }
  if (!tolerant && result.status !== 0) {
    throw new Error(`command failed (exit ${result.status}): ${command}`)
  }
}

export default function buildSqlitePlugin() {
  try {
    // 1) 编译 sqlite-plugin（tsc -> dist/）。tsc 会因 @types/web-bluetooth 等既有
    //    TS2304 报非零退出，但仍会 emit —— 容忍非零退出（与其 postinstall 的
    //    `npm run build || exit 0` 一致）。
    run('pnpm run build', sqlitePluginDirPath, { tolerant: true })

    // 2) 把原生模块 better-sqlite3 重建为 **Electron ABI**（放最后，作为运行/打包前的
    //    最终状态）。better-sqlite3@12 非 N-API：默认 prebuild 是 node-vXXX，Electron
    //    进程加载会报「NODE_MODULE_VERSION 115 vs 140」而崩。electron-builder
    //    install-app-deps 会按 electron-builder.yml 的 Electron 版本装 electron-vXXX
    //    预编译产物。dev / build / build:unpack / build:win 都经本步骤，故 UI（含 E2E
    //    打包产物）拿到正确 ABI。
    //    注意：这会让 node_modules 的 better-sqlite3 变为 Electron ABI；Node 侧
    //    （`pnpm start` CLI、vitest）需要 node ABI —— 根 `pnpm start` / `pnpm test:*`
    //    会先经 `rebuild:better-sqlite3:node` 重建回 node ABI（见根 package.json）。
    run('npx electron-builder install-app-deps', uiDirPath)
  } catch (error) {
    console.error('error encounter when build sqlite plugin:')
    console.error(error)
    process.exit(1)
  }
}
