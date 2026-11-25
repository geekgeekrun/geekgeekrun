import { describe, expect, it, vi } from 'vitest'
import { readWindowsAppPaths, readWindowsProductVersions } from './probe'
import type { ProbeExec } from './types'

const execReturning = (stdout: string): ProbeExec => vi.fn(async () => ({ stdout }))

describe('readWindowsProductVersions', () => {
  it('解析批量结果', async () => {
    const exec = execReturning(
      JSON.stringify([
        { path: 'C:\\a\\chrome.exe', version: '144.0.7559.133' },
        { path: 'C:\\b\\msedge.exe', version: null }
      ])
    )

    const versions = await readWindowsProductVersions(['C:\\a\\chrome.exe', 'C:\\b\\msedge.exe'], {
      exec,
      platform: 'win32',
      env: {}
    })

    expect(versions.get('C:\\a\\chrome.exe')).toBe('144.0.7559.133')
    expect(versions.get('C:\\b\\msedge.exe')).toBeNull()
  })

  it('单条结果也兼容', async () => {
    const exec = execReturning(JSON.stringify({ path: 'C:\\a\\chrome.exe', version: '144.0' }))

    const versions = await readWindowsProductVersions(['C:\\a\\chrome.exe'], {
      exec,
      platform: 'win32'
    })

    expect(versions.get('C:\\a\\chrome.exe')).toBe('144.0')
  })

  it('执行失败时全部为 null', async () => {
    const exec: ProbeExec = vi.fn(async () => {
      throw new Error('timeout')
    })

    const versions = await readWindowsProductVersions(['C:\\a\\chrome.exe'], {
      exec,
      platform: 'win32'
    })

    expect(versions.get('C:\\a\\chrome.exe')).toBeNull()
  })

  it('非 Windows 不调用执行器', async () => {
    const exec = vi.fn<ProbeExec>()

    const versions = await readWindowsProductVersions(['C:\\a\\chrome.exe'], {
      exec,
      platform: 'linux'
    })

    expect(exec).not.toHaveBeenCalled()
    expect(versions.get('C:\\a\\chrome.exe')).toBeNull()
  })

  it('候选路径经环境变量传入，并带 5 秒超时', async () => {
    const exec = execReturning('[]')

    await readWindowsProductVersions(['C:\\a\\chrome.exe'], {
      exec,
      platform: 'win32',
      env: { FOO: 'bar' }
    })

    const call = (exec as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[2].env.FOO).toBe('bar')
    expect(call[2].env.GGR_BROWSER_PROBE_PATHS).toBe(JSON.stringify(['C:\\a\\chrome.exe']))
    expect(call[2].timeout).toBe(5000)
  })
})

describe('readWindowsAppPaths', () => {
  it('解析 App Paths 并去掉引号、去重', async () => {
    const exec = execReturning(
      JSON.stringify([
        { key: 'chrome.exe', path: '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"' },
        {
          key: 'chrome.exe',
          path: 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
        },
        {
          key: 'chrome.exe',
          path: 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
        }
      ])
    )

    const paths = await readWindowsAppPaths(['chrome.exe'], { exec, platform: 'win32' })

    expect(paths.get('chrome.exe')).toEqual([
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
    ])
  })

  it('执行失败返回空 Map', async () => {
    const exec: ProbeExec = vi.fn(async () => {
      throw new Error('spawn failed')
    })

    const paths = await readWindowsAppPaths(['chrome.exe'], { exec, platform: 'win32' })

    expect(paths.size).toBe(0)
  })

  it('非 Windows 不调用执行器', async () => {
    const exec = vi.fn<ProbeExec>()

    const paths = await readWindowsAppPaths(['chrome.exe'], { exec, platform: 'darwin' })

    expect(exec).not.toHaveBeenCalled()
    expect(paths.size).toBe(0)
  })
})
