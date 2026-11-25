import { describe, expect, it, vi } from 'vitest'
import type { BrowserInfo } from '../browser-history'
import type { PlaywrightResolverDeps } from './resolve-playwright'
import { resolvePlaywrightBrowserWithDeps } from './resolve-playwright'
import type { BrowserEngine } from './types'

const makeInfo = (path: string): BrowserInfo => ({
  browser: 'Google Chrome 144.0.0.0',
  executablePath: path,
  engine: 'chromium',
  compatibility: 'verified'
})

const makeDeps = (overrides: Partial<PlaywrightResolverDeps> = {}): PlaywrightResolverDeps => ({
  getEngine: vi.fn(async () => 'chromium' as BrowserEngine),
  resolveChromium: vi.fn(async () => null),
  getManagedExecutablePath: vi.fn(async () => null),
  ...overrides
})

describe('resolvePlaywrightBrowserWithDeps', () => {
  it('chromium 委托给 Chromium 解析器', async () => {
    const browser = makeInfo('C:\\chrome.exe')
    const deps = makeDeps({ resolveChromium: vi.fn(async () => browser) })

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'chromium',
      needsDownload: false,
      browser
    })
  })

  it('chromium 找不到浏览器时 browser 为 null', async () => {
    const deps = makeDeps()

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'chromium',
      needsDownload: false,
      browser: null
    })
  })

  it('firefox 自管构建存在时返回托管浏览器', async () => {
    const deps = makeDeps({
      getEngine: vi.fn(async () => 'firefox' as BrowserEngine),
      getManagedExecutablePath: vi.fn(async () => '/managed/firefox/firefox.exe')
    })

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'firefox',
      needsDownload: false,
      browser: {
        browser: 'Playwright Firefox',
        executablePath: '/managed/firefox/firefox.exe',
        engine: 'firefox',
        compatibility: 'managed'
      }
    })
  })

  it('webkit 自管构建存在时返回托管浏览器', async () => {
    const deps = makeDeps({
      getEngine: vi.fn(async () => 'webkit' as BrowserEngine),
      getManagedExecutablePath: vi.fn(async () => '/managed/webkit/webkit.exe')
    })

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'webkit',
      needsDownload: false,
      browser: {
        browser: 'Playwright WebKit',
        executablePath: '/managed/webkit/webkit.exe',
        engine: 'webkit',
        compatibility: 'managed'
      }
    })
  })

  it('自管构建缺失时要求下载', async () => {
    const deps = makeDeps({
      getEngine: vi.fn(async () => 'firefox' as BrowserEngine),
      getManagedExecutablePath: vi.fn(async () => null)
    })

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'firefox',
      needsDownload: true,
      browser: null
    })
  })

  it('引擎偏好读取失败时回落 chromium', async () => {
    const browser = makeInfo('C:\\chrome.exe')
    const deps = makeDeps({
      getEngine: vi.fn(async () => {
        throw new Error('preference broken')
      }),
      resolveChromium: vi.fn(async () => browser)
    })

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'chromium',
      needsDownload: false,
      browser
    })
  })

  it('托管路径查询失败时要求下载', async () => {
    const deps = makeDeps({
      getEngine: vi.fn(async () => 'webkit' as BrowserEngine),
      getManagedExecutablePath: vi.fn(async () => {
        throw new Error('playwright unavailable')
      })
    })

    await expect(resolvePlaywrightBrowserWithDeps(deps)).resolves.toEqual({
      engine: 'webkit',
      needsDownload: true,
      browser: null
    })
  })
})
