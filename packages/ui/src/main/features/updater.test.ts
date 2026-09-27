import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// —— os 替身：用于控制 platform / arch，驱动资产筛选分支 ——
const osMock = vi.hoisted(() => ({
  platform: vi.fn<() => NodeJS.Platform>(() => 'win32' as NodeJS.Platform),
  arch: vi.fn<() => string>(() => 'x64')
}))
vi.mock('node:os', () => ({
  default: { platform: osMock.platform, arch: osMock.arch }
}))

// —— package.json：固定当前版本以便对 semver 比较结果做确定性断言 ——
vi.mock('../../../package.json', () => ({ default: { version: '1.0.0' } }))

// —— gtag：埋点替身，隔离网络 / electron ——
const gtagMock = vi.hoisted(() => vi.fn())
vi.mock('../utils/gtag', () => ({ default: gtagMock }))

import { checkUpdateForUi } from './updater'

const fetchMock = vi.fn()

function mockFetchJson(data: unknown) {
  fetchMock.mockResolvedValue({ json: async () => data })
}

function makeRelease(overrides: Record<string, unknown> = {}) {
  return {
    tag_name: 'ui-v2.0.0',
    prerelease: false,
    draft: false,
    html_url: 'https://example.com/release',
    body: 'note',
    assets: [{ name: 'geekgeekrun-setup.exe', browser_download_url: 'https://dl/app.exe' }],
    ...overrides
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  gtagMock.mockReset()
  osMock.platform.mockReturnValue('win32' as NodeJS.Platform)
  osMock.arch.mockReturnValue('x64')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('checkUpdateForUi —— 网络异常', () => {
  it('fetch reject 时上报 check_update_error 并返回 null', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const res = await checkUpdateForUi()
    expect(res).toBeNull()
    expect(gtagMock).toHaveBeenCalledWith('check_update_error', expect.any(Object))
  })

  it('返回非数组（如限流对象）时上报错误并返回 null', async () => {
    mockFetchJson({ message: 'API rate limit exceeded' })
    const res = await checkUpdateForUi()
    expect(res).toBeNull()
    expect(gtagMock).toHaveBeenCalledWith('check_update_error', expect.any(Object))
  })
})

describe('checkUpdateForUi —— release 过滤', () => {
  it('全部为 draft / prerelease 时返回 null', async () => {
    mockFetchJson([
      makeRelease({ draft: true }),
      makeRelease({ prerelease: true })
    ])
    expect(await checkUpdateForUi()).toBeNull()
  })

  it('选取首个非 draft 非 prerelease 的 release', async () => {
    mockFetchJson([
      makeRelease({ draft: true, tag_name: 'ui-v9.9.9' }),
      makeRelease({ tag_name: 'ui-v2.0.0' })
    ])
    const res = await checkUpdateForUi()
    expect(res?.releaseVersion).toBe('2.0.0')
  })
})

describe('checkUpdateForUi —— semver 比较', () => {
  it('新版本不高于当前版本时返回 null', async () => {
    mockFetchJson([makeRelease({ tag_name: 'ui-v1.0.0' })])
    expect(await checkUpdateForUi()).toBeNull()
  })

  it('新版本更高时返回更新信息并上报 update_found', async () => {
    mockFetchJson([makeRelease({ tag_name: 'ui-v2.3.1' })])
    const res = await checkUpdateForUi()
    expect(res).toEqual({
      releaseVersion: '2.3.1',
      releasePageUrl: 'https://example.com/release',
      assetUrl: 'https://dl/app.exe',
      assetName: 'geekgeekrun-setup.exe',
      releaseNote: 'note'
    })
    expect(gtagMock).toHaveBeenCalledWith(
      'update_found',
      expect.objectContaining({ currentVersion: '1.0.0', newVersion: '2.3.1' })
    )
  })

  it('剥离 tag_name 的 ui-v 前缀后再比较', async () => {
    mockFetchJson([makeRelease({ tag_name: 'ui-v1.0.1' })])
    const res = await checkUpdateForUi()
    expect(res?.releaseVersion).toBe('1.0.1')
  })
})

describe('checkUpdateForUi —— 资产筛选（findTargetAsset）', () => {
  it('win32：唯一 .exe 资产被选中', async () => {
    osMock.platform.mockReturnValue('win32' as NodeJS.Platform)
    mockFetchJson([
      makeRelease({
        assets: [
          { name: 'app.exe', browser_download_url: 'https://dl/app.exe' },
          { name: 'app.dmg', browser_download_url: 'https://dl/app.dmg' }
        ]
      })
    ])
    const res = await checkUpdateForUi()
    expect(res?.assetName).toBe('app.exe')
  })

  it('无匹配平台资产时返回 null', async () => {
    osMock.platform.mockReturnValue('win32' as NodeJS.Platform)
    mockFetchJson([
      makeRelease({ assets: [{ name: 'app.dmg', browser_download_url: 'https://dl/app.dmg' }] })
    ])
    expect(await checkUpdateForUi()).toBeNull()
  })

  it('win32：多个 .exe 且都不含 arch 时，按名字排序取第一个（KI-6 已修：此前静默返回 null）', async () => {
    osMock.platform.mockReturnValue('win32' as NodeJS.Platform)
    mockFetchJson([
      makeRelease({
        assets: [
          { name: 'app-b.exe', browser_download_url: 'https://dl/b.exe' },
          { name: 'app-a.exe', browser_download_url: 'https://dl/a.exe' }
        ]
      })
    ])
    const res = await checkUpdateForUi()
    expect(res, '有新版就该提示，不该因为消歧不了而静默').not.toBeNull()
    expect(res?.assetName, '任意但稳定：按名字排序取第一个').toBe('app-a.exe')
  })

  it('win32：多个 .exe 时优先按 arch 精确匹配', async () => {
    osMock.platform.mockReturnValue('win32' as NodeJS.Platform)
    osMock.arch.mockReturnValue('x64')
    mockFetchJson([
      makeRelease({
        assets: [
          { name: 'app_arm64.exe', browser_download_url: 'https://dl/arm.exe' },
          { name: 'app_x64.exe', browser_download_url: 'https://dl/x64.exe' }
        ]
      })
    ])
    expect((await checkUpdateForUi())?.assetName).toBe('app_x64.exe')
  })

  it('linux：多个 .deb 同样不再静默失效', async () => {
    osMock.platform.mockReturnValue('linux' as NodeJS.Platform)
    osMock.arch.mockReturnValue('x64')
    mockFetchJson([
      makeRelease({
        assets: [
          { name: 'app-b.deb', browser_download_url: 'https://dl/b.deb' },
          { name: 'app-a.deb', browser_download_url: 'https://dl/a.deb' }
        ]
      })
    ])
    expect((await checkUpdateForUi())?.assetName).toBe('app-a.deb')
  })

  it('darwin：多个 .dmg 按当前 arch 消歧', async () => {
    osMock.platform.mockReturnValue('darwin' as NodeJS.Platform)
    osMock.arch.mockReturnValue('arm64')
    mockFetchJson([
      makeRelease({
        assets: [
          { name: 'app_x64.dmg', browser_download_url: 'https://dl/x64.dmg' },
          { name: 'app_arm64.dmg', browser_download_url: 'https://dl/arm64.dmg' }
        ]
      })
    ])
    const res = await checkUpdateForUi()
    expect(res?.assetName).toBe('app_arm64.dmg')
  })

  it('资产为空数组时返回 null', async () => {
    mockFetchJson([makeRelease({ assets: [] })])
    expect(await checkUpdateForUi()).toBeNull()
  })
})
