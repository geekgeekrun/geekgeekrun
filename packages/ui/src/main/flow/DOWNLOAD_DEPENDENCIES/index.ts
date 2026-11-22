import { app } from 'electron'
import { checkAndDownloadPuppeteerExecutable } from './utils/puppeteer-executable/index'
import {
  buildDownloadErrorMessage,
  createProgressWatchdog,
  type DownloadErrorMessage,
  type ProgressWatchdog
} from './protocol'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import gtag from '../../utils/gtag'

/**
 * 浏览器依赖下载子进程。
 *
 * 与父窗口的通道是 **Electron IPC**（`process.send` / `child.on('message')`），
 * 不再使用 fd 3 + JSONL。这个进程不是 daemon 任务，失败原因随消息回传，
 * 退出码只表达成功（0）/失败（1）。
 */
type DownloadMessage = {
  type:
    | 'NEED_RESETUP_DEPENDENCIES'
    | 'PUPPETEER_DOWNLOAD_PROGRESS'
    | 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR'
  [key: string]: unknown
}

function sendMessage(message: DownloadMessage | DownloadErrorMessage): void {
  try {
    process.send?.(message)
  } catch (err) {
    // 父进程已经退出时 send 会抛；下载失败已经发生，这里只记录，不让收尾再抛一次
    console.warn('[download-dependencies] 无法回传消息:', err)
  }
}

function sendError(err: unknown): void {
  sendMessage(buildDownloadErrorMessage(err))
}

export const downloadDependenciesForInit = async () => {
  process.on('disconnect', () => app.exit())
  process.on('uncaughtException', (err) => {
    console.error(err)
    sendError(err)
    app.exit(1)
  })

  sendMessage({ type: 'NEED_RESETUP_DEPENDENCIES' })

  let watchdog: ProgressWatchdog | null = null
  try {
    const promiseWithResolver = (() => {
      const o = {} as unknown as {
        promise: Promise<unknown>
        resolve: (result: unknown) => void
        reject: (reason: unknown) => void
      }
      o.promise = new Promise((resolve, reject) => {
        o.resolve = resolve
        o.reject = reject
      })
      return o
    })()

    watchdog = createProgressWatchdog({
      onTimeout: () => {
        // will encounter this when network disconnected when downloading
        promiseWithResolver.reject(new Error('PROGRESS_NOT_CHANGED_TOO_LONG'))
      }
    })
    let throttleProgressTimer: ReturnType<typeof setTimeout> | null = null
    checkAndDownloadPuppeteerExecutable({
      downloadProgressCallback(downloadedBytes: number, totalBytes: number) {
        watchdog?.onProgress(downloadedBytes, totalBytes)
        if (downloadedBytes === totalBytes) {
          if (throttleProgressTimer) clearTimeout(throttleProgressTimer)
          throttleProgressTimer = null
        }

        if (!throttleProgressTimer) {
          sendMessage({
            type: 'PUPPETEER_DOWNLOAD_PROGRESS',
            totalBytes,
            downloadedBytes
          })
          throttleProgressTimer = setTimeout(() => {
            throttleProgressTimer = null
          }, 500)
        }
      }
    })
      .then(() => {
        promiseWithResolver.resolve(void 0)
      })
      .catch((err) => {
        promiseWithResolver.reject(err)
      })

    await promiseWithResolver.promise
    watchdog?.dispose()
    gtag('browser_download_finished')
    app.exit(0)
  } catch (err) {
    watchdog?.dispose()
    console.error(err)
    gtag('browser_download_error')
    sendError(err)
    await sleep(1000)
    app.exit(1)
  }
}
