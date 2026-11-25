import { describe, expect, it, vi } from 'vitest'
import {
  appendRegistryCandidatePaths,
  enumerateStaticCandidatePaths,
  filterUsableCandidatePaths,
  findUsableWindowsBrowsers
} from './paths'
import type { BrowserCandidate, ProbeExec } from './types'

const makeCandidate = (
  overrides: Partial<BrowserCandidate> & Pick<BrowserCandidate, 'id' | 'minVersion'>
): BrowserCandidate => ({
  displayName: overrides.id,
  engine: 'chromium',
  tier: 'verified',
  exeName: `${overrides.id}.exe`,
  registryKeys: [],
  userPaths: () => [],
  systemPaths: () => [],
  ...overrides
})

describe('enumerateStaticCandidatePaths', () => {
  it('用户级在前、系统级在后，并按候选顺序排列', () => {
    const first = makeCandidate({
      id: 'first',
      minVersion: '1',
      userPaths: () => ['C:\\u\\first.exe'],
      systemPaths: () => ['C:\\s\\first.exe']
    })
    const second = makeCandidate({
      id: 'second',
      minVersion: '1',
      userPaths: () => ['C:\\u\\second.exe']
    })

    expect(enumerateStaticCandidatePaths([first, second], { env: {} })).toEqual([
      { candidate: first, path: 'C:\\u\\first.exe', level: 'user' },
      { candidate: first, path: 'C:\\s\\first.exe', level: 'system' },
      { candidate: second, path: 'C:\\u\\second.exe', level: 'user' }
    ])
  })

  it('大小写与斜杠不同视为同一路径', () => {
    const candidate = makeCandidate({
      id: 'chrome',
      minVersion: '1',
      userPaths: () => ['C:\\Chrome\\chrome.exe'],
      systemPaths: () => ['c:/chrome/CHROME.EXE']
    })

    expect(enumerateStaticCandidatePaths([candidate], { env: {} })).toEqual([
      { candidate, path: 'C:\\Chrome\\chrome.exe', level: 'user' }
    ])
  })
})

describe('appendRegistryCandidatePaths', () => {
  it('追加注册表候选并去重', () => {
    const candidate = makeCandidate({
      id: 'chrome',
      minVersion: '1',
      userPaths: () => ['C:\\chrome.exe'],
      registryKeys: ['chrome.exe']
    })
    const base = enumerateStaticCandidatePaths([candidate], { env: {} })

    const result = appendRegistryCandidatePaths(
      base,
      [candidate],
      new Map([['chrome.exe', ['C:\\chrome.exe', 'C:\\registered\\chrome.exe']]])
    )

    expect(result.map((entry) => entry.path)).toEqual([
      'C:\\chrome.exe',
      'C:\\registered\\chrome.exe'
    ])
    expect(result[1].level).toBe('registry')
  })
})

describe('filterUsableCandidatePaths', () => {
  it('低于门槛与无版本的候选被排除', () => {
    const candidate = makeCandidate({
      id: 'chrome',
      minVersion: '144.0.0.0',
      userPaths: () => ['C:\\old.exe'],
      systemPaths: () => ['C:\\ok.exe']
    })
    const paths = enumerateStaticCandidatePaths([candidate], { env: {} })

    const result = filterUsableCandidatePaths(
      paths,
      new Map([
        ['C:\\old.exe', '143.0.0.0'],
        ['C:\\ok.exe', '144.0.0.0']
      ])
    )

    expect(result).toEqual([{ candidate, executablePath: 'C:\\ok.exe', version: '144.0.0.0' }])
  })

  it('同种浏览器只取第一个命中项', () => {
    const candidate = makeCandidate({
      id: 'chrome',
      minVersion: '144.0.0.0',
      userPaths: () => ['C:\\user.exe'],
      systemPaths: () => ['C:\\system.exe']
    })
    const paths = enumerateStaticCandidatePaths([candidate], { env: {} })

    const result = filterUsableCandidatePaths(
      paths,
      new Map([
        ['C:\\user.exe', '144.0.0.0'],
        ['C:\\system.exe', '145.0.0.0']
      ])
    )

    expect(result).toHaveLength(1)
    expect(result[0].executablePath).toBe('C:\\user.exe')
  })

  it('无版本候选不通过', () => {
    const candidate = makeCandidate({
      id: 'chrome',
      minVersion: '144.0.0.0',
      userPaths: () => ['C:\\chrome.exe']
    })
    const paths = enumerateStaticCandidatePaths([candidate], { env: {} })

    expect(filterUsableCandidatePaths(paths, new Map([['C:\\chrome.exe', null]]))).toEqual([])
  })
})

describe('findUsableWindowsBrowsers', () => {
  it('合并注册表候选、按版本门槛过滤，并优先用户级路径', async () => {
    const chrome = makeCandidate({
      id: 'chrome',
      minVersion: '144.0.7559.133',
      userPaths: () => ['C:\\chrome.exe'],
      registryKeys: ['chrome.exe']
    })
    const exec: ProbeExec = vi.fn(async (_file, _args, options) => {
      if (options.env.GGR_APP_PATH_KEYS) {
        return {
          stdout: JSON.stringify([{ key: 'chrome.exe', path: 'C:\\registered\\chrome.exe' }])
        }
      }
      return {
        stdout: JSON.stringify([
          { path: 'C:\\chrome.exe', version: '144.0.7559.133' },
          { path: 'C:\\registered\\chrome.exe', version: '145.0.0.0' }
        ])
      }
    })

    const result = await findUsableWindowsBrowsers({
      candidates: [chrome],
      env: {},
      platform: 'win32',
      exists: () => true,
      exec
    })

    expect(result).toEqual([
      {
        candidate: chrome,
        executablePath: 'C:\\chrome.exe',
        version: '144.0.7559.133'
      }
    ])
  })

  it('只有注册表候选时也能命中', async () => {
    const chrome = makeCandidate({
      id: 'chrome',
      minVersion: '144.0.7559.133',
      registryKeys: ['chrome.exe']
    })
    const exec: ProbeExec = vi.fn(async (_file, _args, options) => {
      if (options.env.GGR_APP_PATH_KEYS) {
        return {
          stdout: JSON.stringify([{ key: 'chrome.exe', path: 'C:\\registered\\chrome.exe' }])
        }
      }
      return {
        stdout: JSON.stringify([{ path: 'C:\\registered\\chrome.exe', version: '144.0.7559.133' }])
      }
    })

    const result = await findUsableWindowsBrowsers({
      candidates: [chrome],
      env: {},
      platform: 'win32',
      exists: () => false,
      exec
    })

    expect(result[0]?.executablePath).toBe('C:\\registered\\chrome.exe')
  })

  it('非 Windows 返回空列表', async () => {
    const chrome = makeCandidate({
      id: 'chrome',
      minVersion: '144.0.7559.133',
      userPaths: () => ['C:\\chrome.exe']
    })
    const exec = vi.fn<ProbeExec>()

    const result = await findUsableWindowsBrowsers({
      candidates: [chrome],
      env: {},
      platform: 'linux',
      exists: () => true,
      exec
    })

    expect(result).toEqual([])
    expect(exec).not.toHaveBeenCalled()
  })
})
