// 反检测自检（本地、离线，不触达 BOSS 直聘、不出网）。
//
// 用途：验证 Playwright 基座（initBrowser：playwright-extra + stealth + laodeng）在
// Chromium / Firefox 上的反检测装配是否生效——这是 pilot 验收里“反检测自检”一项中
// 可自动化的部分。真实 zhipin 登录采集（需人工扫码、真实网络）不在本脚本范围。
//
// 运行：node packages/launch-bosszhipin-login-page-with-preload-extension/anti-detection-selfcheck.mjs
//   仅 Chromium： BROWSERS=chromium node .../anti-detection-selfcheck.mjs
//
// 检测项：
//   1. navigator.webdriver 未暴露（false / undefined）
//   2. laodeng：被包装的 console.log 经 toString() 仍呈现 "[native code]"（未泄漏包装源码）
//   3. Function.prototype.toString.toString() 亦呈现原生外观（劫持自身被伪装）
import { initBrowser } from '@geekgeekrun/utils/playwright/init-browser.mjs'

const browsers = (process.env.BROWSERS ?? 'chromium,firefox').split(',').map((s) => s.trim())

// 用 data: URL 打开一个本地空白文档，不产生任何网络请求
const BLANK = 'data:text/html,<!doctype html><meta charset=utf-8><title>selfcheck</title>'

async function checkOne(browserType) {
  const { browser, context } = await initBrowser({ browserType, headless: true })
  const results = {}
  try {
    const page = await context.newPage()
    await page.goto(BLANK)

    results.webdriverHidden = await page.evaluate(() => {
      const v = navigator.webdriver
      return v === false || v === undefined
    })
    results.consoleLogNative = await page.evaluate(() => {
      try {
        return Function.prototype.toString.call(console.log).includes('[native code]')
      } catch {
        return false
      }
    })
    results.toStringSelfNative = await page.evaluate(() => {
      try {
        return Function.prototype.toString.toString().includes('[native code]')
      } catch {
        return false
      }
    })
  } finally {
    await browser.close().catch(() => {})
  }
  return results
}

let allPass = true
for (const browserType of browsers) {
  try {
    const r = await checkOne(browserType)
    const pass = r.webdriverHidden && r.consoleLogNative && r.toStringSelfNative
    allPass = allPass && pass
    console.log(`[${browserType}] ${pass ? 'PASS' : 'FAIL'} ${JSON.stringify(r)}`)
  } catch (err) {
    allPass = false
    console.log(`[${browserType}] ERROR ${err?.message ?? err}`)
  }
}
console.log(allPass ? 'SELFCHECK_RESULT: ALL_PASS' : 'SELFCHECK_RESULT: FAIL')
process.exit(allPass ? 0 : 1)
