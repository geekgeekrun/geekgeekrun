import { describe, expect, it } from 'vitest'
import { initBrowser, isCdpPortFallbackExecutable } from './init-browser.mjs'

describe('initBrowser', () => {
  it('未知引擎抛错，不静默回退到 Chromium', async () => {
    await expect(initBrowser({ browserType: 'safari' })).rejects.toThrow(/unsupported browserType/)
  })
})

describe('isCdpPortFallbackExecutable', () => {
  it('识别 360 安全浏览器', () => {
    expect(isCdpPortFallbackExecutable('C:\\Program Files\\360\\360se.exe')).toBe(true)
    expect(isCdpPortFallbackExecutable('/opt/360/360se6.exe')).toBe(true)
  })

  it('其它 Chromium 浏览器不走端口回退', () => {
    expect(
      isCdpPortFallbackExecutable(
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      )
    ).toBe(false)
    expect(isCdpPortFallbackExecutable(undefined)).toBe(false)
  })
})
