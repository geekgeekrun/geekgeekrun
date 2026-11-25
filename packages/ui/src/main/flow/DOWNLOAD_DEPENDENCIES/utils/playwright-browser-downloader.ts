import * as childProcess from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { getManagedBrowserExecutablePath } from '@geekgeekrun/utils/playwright/managed-browser.mjs'
import { playwrightBrowsersPath } from './browser-lookup/playwright-path'

export type ManagedBrowserEngine = 'firefox' | 'webkit'

export const PLAYWRIGHT_DOWNLOAD_ERROR = {
  CLI_NOT_FOUND: 'PLAYWRIGHT_CLI_NOT_FOUND',
  DOWNLOAD_FAILED: 'PLAYWRIGHT_DOWNLOAD_FAILED',
  USER_CANCELLED: 'USER_CANCEL_DOWNLOAD_PLAYWRIGHT'
} as const

export class PlaywrightBrowserDownloadError extends Error {
  constructor(
    public readonly code: string,
    public readonly detail?: unknown
  ) {
    super(code)
    this.name = 'PlaywrightBrowserDownloadError'
  }
}

export interface PlaywrightDownloadChild {
  stdout: NodeJS.ReadableStream | null
  stderr: NodeJS.ReadableStream | null
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  kill(signal?: NodeJS.Signals | number): boolean
}

export interface PlaywrightDownloadSpawnOptions {
  env: NodeJS.ProcessEnv
  stdio: ['ignore', 'pipe', 'pipe']
  windowsHide: boolean
}

export interface PlaywrightBrowserDownloaderDeps {
  execPath: string
  resolveCliPath: () => string
  browsersPath: string
  spawn: (
    command: string,
    args: string[],
    options: PlaywrightDownloadSpawnOptions
  ) => PlaywrightDownloadChild
  listDirs: (dir: string) => string[]
  removeDir: (dir: string) => void
  resolveManagedPath: (engine: ManagedBrowserEngine) => string | null
  onProgress: (percent: number | null) => void
}

export const toUnpackedPlaywrightCliPath = (resolvedPath: string): string =>
  resolvedPath.includes('app.asar')
    ? resolvedPath.replace('app.asar', 'app.asar.unpacked')
    : resolvedPath

const resolveDefaultCliPath = (): string => {
  try {
    return toUnpackedPlaywrightCliPath(require.resolve('playwright/cli.js'))
  } catch (error) {
    throw new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.CLI_NOT_FOUND, error)
  }
}

const listDirs = (dir: string): string[] => {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}

const removeDir = (dir: string): void => {
  fs.rmSync(dir, { recursive: true, force: true })
}

const defaultDeps = (
  onProgress: (percent: number | null) => void
): PlaywrightBrowserDownloaderDeps => ({
  execPath: process.execPath,
  resolveCliPath: resolveDefaultCliPath,
  browsersPath: playwrightBrowsersPath,
  spawn: childProcess.spawn as unknown as PlaywrightBrowserDownloaderDeps['spawn'],
  listDirs,
  removeDir,
  resolveManagedPath: (engine) => getManagedBrowserExecutablePath(engine),
  onProgress
})

const PERCENT_PATTERN = /(\d{1,3})%/g

export class PlaywrightBrowserDownloader {
  private readonly deps: PlaywrightBrowserDownloaderDeps
  private child: PlaywrightDownloadChild | null = null
  private cancelled = false

  constructor(deps: Partial<PlaywrightBrowserDownloaderDeps> = {}) {
    this.deps = { ...defaultDeps(() => undefined), ...deps }
  }

  async download(engine: ManagedBrowserEngine): Promise<string> {
    if (this.child) {
      throw new PlaywrightBrowserDownloadError('DOWNLOAD_IN_PROGRESS')
    }

    const before = new Set(this.deps.listDirs(this.deps.browsersPath))
    this.cancelled = false
    this.deps.onProgress(null)

    let cliPath: string
    try {
      cliPath = this.deps.resolveCliPath()
    } catch (error) {
      this.cleanup(engine, before)
      throw error instanceof PlaywrightBrowserDownloadError
        ? error
        : new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.CLI_NOT_FOUND, error)
    }

    let child: PlaywrightDownloadChild
    try {
      child = this.deps.spawn(this.deps.execPath, [cliPath, 'install', engine], {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          PLAYWRIGHT_BROWSERS_PATH: this.deps.browsersPath
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })
    } catch (error) {
      this.cleanup(engine, before)
      throw new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED, error)
    }
    this.child = child

    const onChunk = (chunk: Buffer | string) => {
      const text = chunk.toString()
      PERCENT_PATTERN.lastIndex = 0
      let match: RegExpExecArray | null
      let lastPercent: number | null = null
      while ((match = PERCENT_PATTERN.exec(text))) {
        lastPercent = Number(match[1])
      }
      if (lastPercent !== null && Number.isFinite(lastPercent)) {
        this.deps.onProgress(Math.min(100, Math.max(0, lastPercent)))
      }
    }
    child.stdout?.on('data', onChunk)
    child.stderr?.on('data', onChunk)

    return await new Promise<string>((resolve, reject) => {
      let settled = false
      const finish = (action: () => void) => {
        if (settled) return
        settled = true
        this.child = null
        action()
      }

      child.on('error', (error) => {
        finish(() => {
          this.cleanup(engine, before)
          reject(
            new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED, error)
          )
        })
      })

      child.on('exit', (code) => {
        finish(() => {
          if (this.cancelled) {
            this.cancelled = false
            this.cleanup(engine, before)
            reject(new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.USER_CANCELLED))
            return
          }
          if (code !== 0) {
            this.cleanup(engine, before)
            reject(
              new PlaywrightBrowserDownloadError(
                PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED,
                `EXIT_${code}`
              )
            )
            return
          }
          const executablePath = this.deps.resolveManagedPath(engine)
          if (!executablePath) {
            this.cleanup(engine, before)
            reject(
              new PlaywrightBrowserDownloadError(
                PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED,
                'EXECUTABLE_NOT_FOUND'
              )
            )
            return
          }
          this.deps.onProgress(100)
          resolve(executablePath)
        })
      })
    })
  }

  cancel(): void {
    if (!this.child) return
    this.cancelled = true
    try {
      this.child.kill('SIGTERM')
    } catch {
      // best effort
    }
  }

  private cleanup(engine: ManagedBrowserEngine, before: Set<string>): void {
    const after = this.deps.listDirs(this.deps.browsersPath)
    for (const name of after) {
      if (!name.startsWith(`${engine}-`)) continue
      if (before.has(name)) continue
      try {
        this.deps.removeDir(path.join(this.deps.browsersPath, name))
      } catch {
        // best effort
      }
    }
  }
}
