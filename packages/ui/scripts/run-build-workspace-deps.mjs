import buildDaemon from './steps/build-daemon.mjs'
import buildSqlitePlugin from './steps/build-sqlite-plugin.mjs'

// 顺序有讲究：sqlite-plugin 那一步最后会跑 `electron-builder install-app-deps`
// 把 better-sqlite3 重建为 Electron ABI，必须留在最后作为运行/打包前的最终状态。
buildDaemon()
buildSqlitePlugin()
