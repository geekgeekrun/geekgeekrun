import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildMockServerLaunch,
  buildPreviewWindowUrl,
  buildSimulationExtraEnv,
  resolveMockPackageDirFrom
} from './mock-preview-launch'

describe('resolveMockPackageDirFrom', () => {
  it('正式包从 resources 解析随包分发的预览资源', () => {
    const resourcesPath = path.join('C:', 'app', 'resources')
    const mockDir = path.join(resourcesPath, 'mock-boss-site')
    const exists = (filePath: string) =>
      [
        path.join(mockDir, 'dist', 'index.html'),
        path.join(mockDir, 'server-dist', 'production-server.mjs')
      ].includes(filePath)
    expect(
      resolveMockPackageDirFrom({
        isPackaged: true,
        resourcesPath,
        appPath: path.join('C:', 'app', 'resources', 'app.asar'),
        cwd: path.join('C:', 'elsewhere'),
        exists
      })
    ).toBe(mockDir)
  })

  it('正式包缺少静态产物或服务 bundle 时不可用', () => {
    expect(
      resolveMockPackageDirFrom({
        isPackaged: true,
        resourcesPath: path.join('C:', 'app', 'resources'),
        appPath: '',
        cwd: '',
        exists: () => false
      })
    ).toBeNull()
  })

  it('开发环境优先从工作目录找 mock-boss-site', () => {
    // `D:` 只在 Windows 上代表盘符；Linux 上 `path.resolve(cwd, ...)` 与
    // `path.join(cwd, ...)` 会得出不同结果，必须用平台对应的绝对路径。
    const cwd = process.platform === 'win32' ? path.join('D:', 'repo') : path.resolve('/repo')
    const mockDir = path.join(cwd, 'packages', 'mock-boss-site')
    expect(
      resolveMockPackageDirFrom({
        isPackaged: false,
        resourcesPath: '',
        appPath: path.join('D:', 'repo', 'packages', 'ui'),
        cwd,
        exists: (filePath) => filePath === path.join(mockDir, 'package.json')
      })
    ).toBe(mockDir)
  })

  it('开发环境回退到 appPath 同级的 mock-boss-site', () => {
    const appPath = path.join('D:', 'repo', 'packages', 'ui')
    const mockDir = path.resolve(appPath, '..', 'mock-boss-site')
    expect(
      resolveMockPackageDirFrom({
        isPackaged: false,
        resourcesPath: '',
        appPath,
        cwd: path.join('D:', 'elsewhere'),
        exists: (filePath) => filePath === path.join(mockDir, 'package.json')
      })
    ).toBe(mockDir)
  })
})

describe('buildMockServerLaunch', () => {
  it('正式包用 Node 模式启动随包服务 bundle', () => {
    const mockPackageDir = path.join('C:', 'app', 'resources', 'mock-boss-site')
    const launch = buildMockServerLaunch({
      isPackaged: true,
      mockPackageDir,
      port: 51234,
      configPath: path.join('C:', 'tmp', 'boss.json'),
      runConfigPath: path.join('C:', 'tmp', 'run-boss.json'),
      execPath: 'electron.exe',
      baseEnv: { GEEKGEEKRUN_HOME: 'C:/runtime' }
    })
    expect(launch.command).toBe('electron.exe')
    expect(launch.args).toEqual([
      path.join(mockPackageDir, 'server-dist', 'production-server.mjs')
    ])
    expect(launch.env).toMatchObject({
      ELECTRON_RUN_AS_NODE: '1',
      MOCK_BOSS_CONFIG: path.join('C:', 'tmp', 'boss.json'),
      MOCK_RUN_CONFIG: path.join('C:', 'tmp', 'run-boss.json'),
      MOCK_JOBS_COUNT: '500',
      PORT: '51234',
      MOCK_STATIC_DIR: path.join(mockPackageDir, 'dist'),
      GEEKGEEKRUN_HOME: 'C:/runtime'
    })
  })

  it('开发环境继续启动 Vite dev server', () => {
    const mockPackageDir = path.resolve(process.cwd(), 'packages', 'mock-boss-site')
    const launch = buildMockServerLaunch({
      isPackaged: false,
      mockPackageDir,
      port: 5180,
      configPath: path.join('C:', 'tmp', 'boss.json'),
      runConfigPath: path.join('C:', 'tmp', 'run-boss.json'),
      execPath: 'electron.exe',
      baseEnv: {}
    })
    expect(launch.command).toBe('electron.exe')
    expect(launch.args[0].endsWith(path.join('vite', 'bin', 'vite.js'))).toBe(true)
    expect(launch.args).toContain('127.0.0.1')
    expect(launch.args).toContain('5180')
    expect(launch.env.PORT).toBeUndefined()
    expect(launch.env.MOCK_STATIC_DIR).toBeUndefined()
    expect(launch.env.MOCK_RUN_CONFIG).toBe(path.join('C:', 'tmp', 'run-boss.json'))
  })
})

describe('buildSimulationExtraEnv', () => {
  it('模拟运行注入缓存开关、运行快照与进度上报地址', () => {
    expect(
      buildSimulationExtraEnv({
        baseUrl: 'http://127.0.0.1:5180',
        runConfigPath: 'C:/tmp/run-boss.json'
      })
    ).toEqual({
      GEEKGEEKRUN_MOCK_BOSS_URL: 'http://127.0.0.1:5180',
      GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE: 'C:/tmp/run-boss.json',
      GEEKGEEKRUN_SIMULATION_PROGRESS_URL:
        'http://127.0.0.1:5180/mock/simulation-progress',
      GEEKGEEKRUN_DRY_RUN: '1',
      GEEKGEEKRUN_SKIP_LOGIN_CHECK: '1',
      GEEKGEEKRUN_AI_FILTER_CACHE: 'readwrite'
    })
  })

  it('可显式关闭缓存', () => {
    expect(
      buildSimulationExtraEnv({
        baseUrl: 'http://127.0.0.1:5180',
        runConfigPath: 'C:/tmp/run-boss.json',
        cacheEnabled: false
      })
    ).not.toHaveProperty('GEEKGEEKRUN_AI_FILTER_CACHE')
  })

  it('运行快照与预览配置不是同一个路径', () => {
    expect(
      buildSimulationExtraEnv({
        baseUrl: 'http://127.0.0.1:5180',
        runConfigPath: 'C:/tmp/run-boss.json'
      }).GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE
    ).not.toBe('C:/tmp/boss.json')
  })
})

describe('buildPreviewWindowUrl', () => {
  it('普通预览不带运行标记', () => {
    expect(buildPreviewWindowUrl('http://127.0.0.1:5180')).toBe(
      'http://127.0.0.1:5180/web/geek/jobs?live=1'
    )
  })

  it('模拟运行带 simulate=1，首屏即按运行中渲染', () => {
    expect(buildPreviewWindowUrl('http://127.0.0.1:5180', { simulate: true })).toBe(
      'http://127.0.0.1:5180/web/geek/jobs?live=1&simulate=1'
    )
  })
})
