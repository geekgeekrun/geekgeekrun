import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

/** 纯路径/启动参数解析，便于在不加载 Electron 的单测里验证开发与正式两种形态。 */
export function resolveMockPackageDirFrom({
  isPackaged,
  resourcesPath,
  appPath,
  cwd,
  exists = fs.existsSync
}: {
  isPackaged: boolean
  resourcesPath: string
  appPath: string
  cwd: string
  exists?: (filePath: string) => boolean
}): string | null {
  const candidates = isPackaged
    ? [path.join(resourcesPath, 'mock-boss-site')]
    : [
        path.resolve(cwd, 'packages', 'mock-boss-site'),
        path.resolve(appPath, '..', 'mock-boss-site')
      ]
  for (const dir of candidates) {
    const hasDevServer = exists(path.join(dir, 'package.json'))
    const hasPackedServer =
      exists(path.join(dir, 'dist', 'index.html')) &&
      exists(path.join(dir, 'server-dist', 'production-server.mjs'))
    if (hasDevServer || hasPackedServer) return dir
  }
  return null
}

export function buildSimulationExtraEnv({
  baseUrl,
  configPath,
  cacheEnabled = true
}: {
  baseUrl: string
  configPath: string
  cacheEnabled?: boolean
}): Record<string, string> {
  return {
    GEEKGEEKRUN_MOCK_BOSS_URL: baseUrl,
    GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE: configPath,
    GEEKGEEKRUN_DRY_RUN: '1',
    GEEKGEEKRUN_SKIP_LOGIN_CHECK: '1',
    ...(cacheEnabled ? { GEEKGEEKRUN_AI_FILTER_CACHE: 'readwrite' } : {})
  }
}

export function buildMockServerLaunch({
  isPackaged,
  mockPackageDir,
  port,
  configPath,
  execPath = process.execPath,
  baseEnv = process.env
}: {
  isPackaged: boolean
  mockPackageDir: string
  port: number
  configPath: string
  execPath?: string
  baseEnv?: NodeJS.ProcessEnv
}): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = {
    ...baseEnv,
    ELECTRON_RUN_AS_NODE: '1',
    MOCK_BOSS_CONFIG: configPath,
    // 「测试筛选条件」一页最多加载 500 个职位（mock 读库默认只取 300）
    MOCK_JOBS_COUNT: '500'
  }
  if (isPackaged) {
    env.PORT = String(port)
    env.MOCK_STATIC_DIR = path.join(mockPackageDir, 'dist')
    return {
      command: execPath,
      args: [path.join(mockPackageDir, 'server-dist', 'production-server.mjs')],
      env
    }
  }
  const requireFromMock = createRequire(path.join(mockPackageDir, 'package.json'))
  const viteBin = path.join(
    path.dirname(requireFromMock.resolve('vite/package.json')),
    'bin',
    'vite.js'
  )
  return {
    command: execPath,
    args: [
      viteBin,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
      '--clearScreen',
      'false'
    ],
    env
  }
}
