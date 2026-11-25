import { describe, expect, it } from 'vitest'
import { BROWSER_CANDIDATES } from './registry'
import { parseVersion } from './version'

const env = {
  LOCALAPPDATA: 'D:\\Profiles\\test-user\\AppData\\Local',
  APPDATA: 'D:\\Profiles\\test-user\\AppData\\Roaming',
  ProgramFiles: 'D:\\Apps',
  'ProgramFiles(x86)': 'D:\\Apps32'
}

describe('BROWSER_CANDIDATES', () => {
  it('按 4 个已验证 + 3 个降级浏览器登记', () => {
    expect(
      BROWSER_CANDIDATES.filter((candidate) => candidate.tier === 'verified').map(
        (candidate) => candidate.id
      )
    ).toEqual(['chrome', 'edge', 'opera', 'yandex'])
    expect(
      BROWSER_CANDIDATES.filter((candidate) => candidate.tier === 'degraded').map(
        (candidate) => candidate.id
      )
    ).toEqual(['360se', '360chromex', 'quark'])
  })

  it('id 唯一', () => {
    const ids = BROWSER_CANDIDATES.map((candidate) => candidate.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('门槛版本可解析', () => {
    for (const candidate of BROWSER_CANDIDATES) {
      expect(parseVersion(candidate.minVersion), candidate.id).not.toBeNull()
    }
  })

  it('每个浏览器至少有一个候选路径，且都以 exeName 结尾', () => {
    for (const candidate of BROWSER_CANDIDATES) {
      const paths = [...candidate.userPaths(env), ...candidate.systemPaths(env)]
      expect(paths.length, candidate.id).toBeGreaterThan(0)
      for (const path of paths) {
        expect(
          path.toLowerCase().endsWith(candidate.exeName.toLowerCase()),
          `${candidate.id}: ${path}`
        ).toBe(true)
        expect(path, `${candidate.id}: ${path}`).not.toContain('/')
      }
    }
  })

  it('每个浏览器都有注册表补充键', () => {
    for (const candidate of BROWSER_CANDIDATES) {
      expect(candidate.registryKeys.length, candidate.id).toBeGreaterThan(0)
    }
  })

  it('候选路径完全由环境变量推导，不写死用户名或盘符', () => {
    const customEnv = {
      LOCALAPPDATA: 'D:\\Profiles\\custom-user\\AppData\\Local',
      APPDATA: 'D:\\Profiles\\custom-user\\AppData\\Roaming',
      ProgramFiles: 'D:\\Apps',
      'ProgramFiles(x86)': 'D:\\Apps32'
    }

    for (const candidate of BROWSER_CANDIDATES) {
      for (const path of candidate.userPaths(customEnv)) {
        expect(
          path.startsWith(customEnv.LOCALAPPDATA) || path.startsWith(customEnv.APPDATA),
          `${candidate.id}: ${path}`
        ).toBe(true)
      }
      for (const path of candidate.systemPaths(customEnv)) {
        expect(
          path.startsWith(customEnv.ProgramFiles) ||
            path.startsWith(customEnv['ProgramFiles(x86)']),
          `${candidate.id}: ${path}`
        ).toBe(true)
      }
    }
  })
})
