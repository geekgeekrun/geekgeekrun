// 手动验收入口：用 Playwright 基座跑一次真实 zhipin 登录采集（需人工扫码）。
//
// 用法（任意 shell 均可，无需转义）：
//   node packages/launch-bosszhipin-login-page-with-preload-extension/run-login.mjs            # 默认 chromium
//   node packages/launch-bosszhipin-login-page-with-preload-extension/run-login.mjs firefox    # firefox
//   node packages/launch-bosszhipin-login-page-with-preload-extension/run-login.mjs --engine=firefox
//
// 说明：这是真实产品登录流程，会把采集到的凭据写入运行时目录
//   （默认 ~/.geekgeekrun，可用环境变量 GEEKGEEKRUN_HOME 指定隔离目录）下的
//   storage/boss-cookies.json 与 storage/boss-local-storage.json。
import { mainWithPlaywright, loginEventBus } from './login-playwright.mjs'

const raw = process.argv.slice(2)
const engineArg =
  raw.find((a) => a.startsWith('--engine='))?.slice('--engine='.length) ??
  raw.find((a) => !a.startsWith('-'))
const browserType = String(engineArg ?? 'chromium').trim().toLowerCase()

if (!['chromium', 'firefox'].includes(browserType)) {
  console.error(`不支持的浏览器：${browserType}（可选 chromium | firefox）`)
  process.exit(2)
}

loginEventBus.on('cookie-collected', (cookies) => {
  console.log(`[${browserType}] 已采集 ${Array.isArray(cookies) ? cookies.length : '?'} 条 cookie；已写入运行时目录。`)
})

console.log(`[${browserType}] 启动登录窗口，请在打开的浏览器中扫码登录…（GEEKGEEKRUN_HOME=${process.env.GEEKGEEKRUN_HOME ?? '默认 ~/.geekgeekrun'}）`)
mainWithPlaywright({ browserType }).catch((err) => {
  console.error('登录采集失败：', err)
  process.exit(1)
})
