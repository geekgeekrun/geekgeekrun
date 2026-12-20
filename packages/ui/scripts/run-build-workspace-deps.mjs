import '../../../scripts/steps/generate-analytics-credentials.mjs'
import buildDaemon from './steps/build-daemon.mjs'
import buildSqlitePlugin from './steps/build-sqlite-plugin.mjs'
import buildLandingPage from './steps/build-landing-page.mjs'

// 顺序有讲究：sqlite-plugin 那一步最后会跑 `electron-builder install-app-deps`
// 把 better-sqlite3 重建为 Electron ABI，必须留在最后作为运行/打包前的最终状态。
// landing-page 只产出静态文件，放最前，失败时不必等 daemon/sqlite 编译。
buildLandingPage()
if (process.argv.includes('--with-preview')) {
  const { default: buildMockPreview } = await import('./steps/build-mock-preview.mjs')
  buildMockPreview()
}
buildDaemon()
buildSqlitePlugin()
