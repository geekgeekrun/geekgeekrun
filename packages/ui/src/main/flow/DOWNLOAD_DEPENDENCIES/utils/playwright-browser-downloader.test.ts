import { EventEmitter } from 'node:events'
import * as path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  PLAYWRIGHT_DOWNLOAD_ERROR,
  PlaywrightBrowserDownloader,
  PlaywrightBrowserDownloadError,
  toUnpackedPlaywrightCliPath,
  type PlaywrightBrowserDownloaderDeps,
  type PlaywrightDownloadChild
} from './playwright-browser-downloader'

class FakeChild extends EventEmitter {
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kill = vi.fn(() => true)
}

const asChild = (child: FakeChild): PlaywrightDownloadChild =>
  child as unknown as PlaywrightDownloadChild

const makeDeps = (overrides: Partial<PlaywrightBrowserDownloaderDeps> = {}) => {
  const child = new FakeChild()
  const spawn = vi.fn(() => asChild(child))
  const deps: PlaywrightBrowserDownloaderDeps = {
    execPath: '/electron',
    resolveCliPath: () => '/app/playwright/cli.js',
    browsersPath: '/browsers',
    spawn,
    listDirs: vi.fn(() => []),
    removeDir: vi.fn(),
    resolveManagedPath: vi.fn(() => '/browsers/firefox-1/firefox.exe'),
    onProgress: vi.fn(),
    ...overrides
  }
  return { child, deps, spawn }
}

describe('PlaywrightBrowserDownloader', () => {
  it('启动 CLI、解析进度并在成功后返回托管路径', async () => {
    const { child, deps, spawn } = makeDeps()

    const promise = new PlaywrightBrowserDownloader(deps).download('firefox')
    child.stderr.emit('data', Buffer.from('|■■■| 25% of 90 MiB\r'))
    child.stderr.emit('data', Buffer.from('|■■■■| 100% of 90 MiB\r'))
    child.emit('exit', 0, null)

    await expect(promise).resolves.toBe('/browsers/firefox-1/firefox.exe')
    expect(spawn).toHaveBeenCalledWith(
      '/electron',
      ['/app/playwright/cli.js', 'install', 'firefox'],
      expect.objectContaining({
        env: expect.objectContaining({
          ELECTRON_RUN_AS_NODE: '1',
          PLAYWRIGHT_BROWSERS_PATH: '/browsers'
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })
    )
    expect(deps.onProgress).toHaveBeenCalledWith(null)
    expect(deps.onProgress).toHaveBeenCalledWith(25)
    expect(deps.onProgress).toHaveBeenCalledWith(100)
    expect(deps.removeDir).not.toHaveBeenCalled()
  })

  it('同一 chunk 内多个百分比取最后一个', async () => {
    const { child, deps } = makeDeps()

    const promise = new PlaywrightBrowserDownloader(deps).download('webkit')
    child.stderr.emit('data', Buffer.from('10%\r50%\r99%\r'))
    child.emit('exit', 0, null)

    await expect(promise).resolves.toBe('/browsers/firefox-1/firefox.exe')
    expect(deps.onProgress).toHaveBeenCalledWith(99)
  })

  it('退出码非 0 时失败并清理本次新建的引擎目录', async () => {
    const { child, deps } = makeDeps({
      listDirs: vi.fn().mockReturnValueOnce([]).mockReturnValueOnce(['firefox-1', 'webkit-1'])
    })

    const promise = new PlaywrightBrowserDownloader(deps).download('firefox')
    child.emit('exit', 1, null)

    await expect(promise).rejects.toMatchObject({
      code: PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED
    })
    expect(deps.removeDir).toHaveBeenCalledWith(path.join('/browsers', 'firefox-1'))
    expect(deps.removeDir).not.toHaveBeenCalledWith(path.join('/browsers', 'webkit-1'))
  })

  it('取消会 kill 子进程并拒绝', async () => {
    const { child, deps } = makeDeps({
      listDirs: vi.fn().mockReturnValueOnce([]).mockReturnValueOnce(['webkit-1'])
    })
    const downloader = new PlaywrightBrowserDownloader(deps)

    const promise = downloader.download('webkit')
    downloader.cancel()
    child.emit('exit', null, 'SIGTERM')

    await expect(promise).rejects.toMatchObject({
      code: PLAYWRIGHT_DOWNLOAD_ERROR.USER_CANCELLED
    })
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    expect(deps.removeDir).toHaveBeenCalledWith(path.join('/browsers', 'webkit-1'))
  })

  it('子进程 error 事件按失败处理', async () => {
    const { child, deps } = makeDeps()

    const promise = new PlaywrightBrowserDownloader(deps).download('firefox')
    child.emit('error', new Error('spawn failed'))

    await expect(promise).rejects.toBeInstanceOf(PlaywrightBrowserDownloadError)
    await expect(promise).rejects.toMatchObject({
      code: PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED
    })
  })

  it('下载成功但找不到可执行文件时失败', async () => {
    const { child, deps } = makeDeps({
      resolveManagedPath: vi.fn(() => null)
    })

    const promise = new PlaywrightBrowserDownloader(deps).download('firefox')
    child.emit('exit', 0, null)

    await expect(promise).rejects.toMatchObject({
      code: PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED
    })
  })

  it('CLI 路径解析失败时报 CLI_NOT_FOUND', async () => {
    const { deps } = makeDeps({
      resolveCliPath: () => {
        throw new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.CLI_NOT_FOUND)
      }
    })

    await expect(new PlaywrightBrowserDownloader(deps).download('firefox')).rejects.toMatchObject({
      code: PLAYWRIGHT_DOWNLOAD_ERROR.CLI_NOT_FOUND
    })
    expect(deps.spawn).not.toHaveBeenCalled()
  })

  it('失败后可重试，第二次成功不清理', async () => {
    const first = new FakeChild()
    const second = new FakeChild()
    const spawn = vi.fn().mockReturnValueOnce(asChild(first)).mockReturnValueOnce(asChild(second))
    const deps = makeDeps({
      spawn,
      listDirs: vi.fn().mockReturnValue([])
    }).deps
    const downloader = new PlaywrightBrowserDownloader(deps)

    const failed = downloader.download('firefox')
    first.emit('exit', 1, null)
    await expect(failed).rejects.toMatchObject({
      code: PLAYWRIGHT_DOWNLOAD_ERROR.DOWNLOAD_FAILED
    })

    const succeeded = downloader.download('firefox')
    second.emit('exit', 0, null)
    await expect(succeeded).resolves.toBe('/browsers/firefox-1/firefox.exe')
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('下载进行中再次调用会被拒绝', async () => {
    const { child, deps } = makeDeps()
    const downloader = new PlaywrightBrowserDownloader(deps)

    const first = downloader.download('firefox')
    await expect(downloader.download('webkit')).rejects.toMatchObject({
      code: 'DOWNLOAD_IN_PROGRESS'
    })

    downloader.cancel()
    child.emit('exit', null, 'SIGTERM')
    await expect(first).rejects.toBeInstanceOf(PlaywrightBrowserDownloadError)
  })
})

describe('toUnpackedPlaywrightCliPath', () => {
  it('app.asar 路径映射到 app.asar.unpacked', () => {
    expect(
      toUnpackedPlaywrightCliPath('C:\\app\\resources\\app.asar\\node_modules\\playwright\\cli.js')
    ).toBe('C:\\app\\resources\\app.asar.unpacked\\node_modules\\playwright\\cli.js')
  })

  it('非 asar 路径保持不变', () => {
    expect(toUnpackedPlaywrightCliPath('/repo/node_modules/playwright/cli.js')).toBe(
      '/repo/node_modules/playwright/cli.js'
    )
  })
})
