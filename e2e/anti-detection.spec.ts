import { test, expect } from '@playwright/test'
// 直接使用登录基座（非 Electron）。本用例是跨浏览器反检测的常驻回归门：
// 验证 Chromium/Firefox 经 initBrowser 装配后，webdriver 未暴露、laodeng 生效。
// 不触达 BOSS、不出网（仅打开本地 data: 空白页）。
// @ts-expect-error —— .mjs 源码无类型声明，运行时可用
import { initBrowser } from '../packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs'

const BLANK = 'data:text/html,<!doctype html><meta charset=utf-8><title>anti-detection</title>'

for (const browserType of ['chromium', 'firefox'] as const) {
  test(`反检测自检 · ${browserType}：webdriver 未暴露 + laodeng 生效`, async () => {
    const { browser, context } = await initBrowser({ browserType, headless: true })
    try {
      const page = await context.newPage()
      await page.goto(BLANK)

      // 1) navigator.webdriver 未暴露（false / undefined）
      const webdriverHidden = await page.evaluate(() => {
        const v = (navigator as unknown as { webdriver?: unknown }).webdriver
        return v === false || v === undefined
      })
      expect(webdriverHidden, 'navigator.webdriver 应未暴露').toBe(true)

      // 2) laodeng：被包装的 console.log 经 toString() 仍呈现 [native code]
      const consoleLogNative = await page.evaluate(() =>
        Function.prototype.toString.call(console.log).includes('[native code]')
      )
      expect(consoleLogNative, 'console.log.toString() 应呈现原生外观').toBe(true)

      // 3) Function.prototype.toString 自身亦呈现原生外观
      const toStringSelfNative = await page.evaluate(() =>
        Function.prototype.toString.toString().includes('[native code]')
      )
      expect(toStringSelfNative, 'toString 劫持自身应被伪装').toBe(true)
    } finally {
      await browser.close().catch(() => {})
    }
  })
}
