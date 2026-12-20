import type { BrowserCandidate } from './types'

const joinWindowsPath = (base: string | undefined, ...segments: string[]): string | null => {
  if (!base) return null
  return [base.replace(/[\\/]+$/, ''), ...segments].join('\\')
}

const compact = (paths: Array<string | null>): string[] =>
  paths.filter((path): path is string => Boolean(path))

export const BROWSER_CANDIDATES: BrowserCandidate[] = [
  {
    id: 'chrome',
    displayName: 'Google Chrome',
    engine: 'chromium',
    tier: 'verified',
    minVersion: '144.0.7559.133',
    exeName: 'chrome.exe',
    registryKeys: ['chrome.exe'],
    userPaths: (env) =>
      compact([joinWindowsPath(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe')
      ])
  },
  {
    id: 'edge',
    displayName: 'Microsoft Edge',
    engine: 'chromium',
    tier: 'verified',
    minVersion: '144.0.3719.93',
    exeName: 'msedge.exe',
    registryKeys: ['msedge.exe'],
    userPaths: (env) =>
      compact([
        joinWindowsPath(env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      ]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      ])
  },
  {
    id: 'opera',
    displayName: 'Opera',
    engine: 'chromium',
    tier: 'verified',
    minVersion: '127.0.5778.14',
    exeName: 'opera.exe',
    registryKeys: ['opera.exe'],
    userPaths: (env) =>
      compact([joinWindowsPath(env.LOCALAPPDATA, 'Programs', 'Opera', 'opera.exe')]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(env.ProgramFiles, 'Opera', 'opera.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], 'Opera', 'opera.exe')
      ])
  },
  {
    id: 'yandex',
    displayName: 'Yandex Browser',
    engine: 'chromium',
    tier: 'verified',
    minVersion: '25.12.3.1126',
    exeName: 'browser.exe',
    registryKeys: ['browser.exe'],
    userPaths: (env) =>
      compact([
        joinWindowsPath(env.LOCALAPPDATA, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe')
      ]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(env.ProgramFiles, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe'),
        joinWindowsPath(
          env['ProgramFiles(x86)'],
          'Yandex',
          'YandexBrowser',
          'Application',
          'browser.exe'
        )
      ])
  },
  {
    id: '360se',
    displayName: '360 安全浏览器',
    engine: 'chromium',
    tier: 'degraded',
    minVersion: '16.1.2552.64',
    exeName: '360se.exe',
    registryKeys: ['360se6.exe', '360se.exe'],
    userPaths: (env) =>
      compact([
        joinWindowsPath(env.APPDATA, '360se6', 'Application', '360se.exe'),
        joinWindowsPath(env.LOCALAPPDATA, '360se6', 'Application', '360se.exe'),
        joinWindowsPath(env.APPDATA, 'secoresdk', '360se6', 'Application', '360se.exe')
      ]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(
          env['ProgramFiles(x86)'],
          '360',
          '360Safe',
          '360se6',
          'Application',
          '360se.exe'
        ),
        joinWindowsPath(env.ProgramFiles, '360', '360Safe', '360se6', 'Application', '360se.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], '360', '360se6', 'Application', '360se.exe'),
        joinWindowsPath(env.ProgramFiles, '360', '360se6', 'Application', '360se.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], '360se6', 'Application', '360se.exe'),
        joinWindowsPath(env.ProgramFiles, '360se6', 'Application', '360se.exe')
      ])
  },
  {
    id: '360chromex',
    displayName: '360 极速浏览器 X',
    engine: 'chromium',
    tier: 'degraded',
    minVersion: '23.1.1187.64',
    exeName: '360ChromeX.exe',
    registryKeys: ['360ChromeX.exe'],
    userPaths: (env) =>
      compact([
        joinWindowsPath(env.LOCALAPPDATA, '360ChromeX', 'Chrome', 'Application', '360ChromeX.exe')
      ]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(env.ProgramFiles, '360ChromeX', 'Chrome', 'Application', '360ChromeX.exe'),
        joinWindowsPath(
          env['ProgramFiles(x86)'],
          '360ChromeX',
          'Chrome',
          'Application',
          '360ChromeX.exe'
        )
      ])
  },
  {
    id: 'quark',
    displayName: '夸克',
    engine: 'chromium',
    tier: 'degraded',
    minVersion: '6.4.0.728',
    exeName: 'Quark.exe',
    registryKeys: ['Quark.exe'],
    userPaths: (env) =>
      compact([
        joinWindowsPath(env.LOCALAPPDATA, 'Programs', 'Quark', 'Quark.exe'),
        joinWindowsPath(env.LOCALAPPDATA, 'Quark', 'Quark', 'Application', 'Quark.exe'),
        joinWindowsPath(env.LOCALAPPDATA, 'Quark', 'Application', 'Quark.exe')
      ]),
    systemPaths: (env) =>
      compact([
        joinWindowsPath(env.ProgramFiles, 'Quark', 'Quark.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], 'Quark', 'Quark.exe'),
        joinWindowsPath(env.ProgramFiles, 'Quark', 'Application', 'Quark.exe'),
        joinWindowsPath(env['ProgramFiles(x86)'], 'Quark', 'Application', 'Quark.exe')
      ])
  }
]
