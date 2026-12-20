import { describe, expect, it, vi } from 'vitest'
import type { BrowserInfo } from '../browser-history'
import type { ChromiumResolverDeps } from './resolve-chromium'
import { resolveChromiumBrowserWithDeps } from './resolve-chromium'
import type { BrowserCandidate, BrowserEngine, BrowserTier, UsableBrowser } from './types'

const makeCandidate = (tier: BrowserTier = 'verified'): BrowserCandidate => ({
  id: 'chrome',
  displayName: 'Google Chrome',
  engine: 'chromium',
  tier,
  minVersion: '144.0.0.0',
  exeName: 'chrome.exe',
  registryKeys: [],
  userPaths: () => [],
  systemPaths: () => []
})

const makeInfo = (path: string, engine: BrowserEngine = 'chromium'): BrowserInfo => ({
  browser: `Browser ${path}`,
  executablePath: path,
  engine,
  compatibility: 'user-specified'
})

const makeUsable = (
  path: string,
  version: string,
  tier: BrowserTier = 'verified'
): UsableBrowser => ({
  candidate: makeCandidate(tier),
  executablePath: path,
  version
})

const makeDeps = (overrides: Partial<ChromiumResolverDeps> = {}): ChromiumResolverDeps => ({
  getRecord: vi.fn(async () => null),
  getCached: vi.fn(async () => null),
  getVerified: vi.fn(async () => []),
  getChromeBin: vi.fn(async () => null),
  getDegraded: vi.fn(async () => []),
  saveRecord: vi.fn(async () => undefined),
  removeRecord: vi.fn(async () => undefined),
  ...overrides
})

describe('resolveChromiumBrowserWithDeps', () => {
  it('上次记录优先于缓存', async () => {
    const record = makeInfo('C:\\recorded.exe')
    const deps = makeDeps({ getRecord: vi.fn(async () => record) })

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toBe(record)
    expect(deps.getCached).not.toHaveBeenCalled()
  })

  it('记录为 Firefox/WebKit 时跳过，继续查 Chromium', async () => {
    const cached = makeInfo('C:\\cached.exe')
    const deps = makeDeps({
      getRecord: vi.fn(async () => makeInfo('C:\\firefox.exe', 'firefox')),
      getCached: vi.fn(async () => cached)
    })

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toBe(cached)
  })

  it('ignoreCached 跳过上次记录', async () => {
    const cached = makeInfo('C:\\cached.exe')
    const deps = makeDeps({
      getRecord: vi.fn(async () => makeInfo('C:\\recorded.exe')),
      getCached: vi.fn(async () => cached)
    })

    await expect(resolveChromiumBrowserWithDeps({ ignoreCached: true }, deps)).resolves.toBe(cached)
    expect(deps.getRecord).not.toHaveBeenCalled()
  })

  it('缓存命中时保存记录', async () => {
    const cached = makeInfo('C:\\cached.exe')
    const deps = makeDeps({ getCached: vi.fn(async () => cached) })

    await resolveChromiumBrowserWithDeps({}, deps)
    expect(deps.saveRecord).toHaveBeenCalledWith(cached)
  })

  it('已验证清单命中时映射名称、引擎与等级', async () => {
    const deps = makeDeps({
      getVerified: vi.fn(async () => [makeUsable('C:\\chrome.exe', '144.0.7559.133')])
    })

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toEqual({
      browser: 'Google Chrome 144.0.7559.133',
      executablePath: 'C:\\chrome.exe',
      engine: 'chromium',
      compatibility: 'verified'
    })
  })

  it('find-chrome-bin 在降级清单之前', async () => {
    const chromeBin = makeInfo('C:\\chrome-bin.exe')
    const deps = makeDeps({
      getChromeBin: vi.fn(async () => chromeBin),
      getDegraded: vi.fn(async () => [makeUsable('C:\\360.exe', '16.1', 'degraded')])
    })

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toBe(chromeBin)
    expect(deps.getDegraded).not.toHaveBeenCalled()
  })

  it('降级清单命中时标记 degraded', async () => {
    const deps = makeDeps({
      getDegraded: vi.fn(async () => [makeUsable('C:\\360.exe', '16.1.2552.64', 'degraded')])
    })

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toEqual({
      browser: 'Google Chrome 16.1.2552.64',
      executablePath: 'C:\\360.exe',
      engine: 'chromium',
      compatibility: 'degraded'
    })
  })

  it('全部落空时清除记录并返回 null', async () => {
    const deps = makeDeps()

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toBeNull()
    expect(deps.removeRecord).toHaveBeenCalledOnce()
  })

  it('noSave 时不写记录', async () => {
    const deps = makeDeps({
      getVerified: vi.fn(async () => [makeUsable('C:\\chrome.exe', '144.0.0.0')])
    })

    await resolveChromiumBrowserWithDeps({ noSave: true }, deps)
    expect(deps.saveRecord).not.toHaveBeenCalled()
  })

  it('单级读取失败不影响后续级别', async () => {
    const cached = makeInfo('C:\\cached.exe')
    const deps = makeDeps({
      getRecord: vi.fn(async () => {
        throw new Error('record broken')
      }),
      getCached: vi.fn(async () => cached)
    })

    await expect(resolveChromiumBrowserWithDeps({}, deps)).resolves.toBe(cached)
  })
})
