import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import { createIsolatedRuntimeDir, launchStandaloneMode, closeApp } from './fixtures/electron-app'

const DOWNLOAD_WINDOW_HINT = 'browserDownloadProgress'

const waitForDownloadWindow = async (
  app: ElectronApplication,
  timeoutMs = 15_000
): Promise<Page> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const win = app.windows().find((item) => item.url().includes(DOWNLOAD_WINDOW_HINT))
    if (win) return win
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('下载进度窗口未出现')
}

const invokeDownload = (assistant: Page, engine: 'firefox' | 'webkit'): Promise<unknown> =>
  assistant.evaluate(
    ({ engine }: { engine: string }) =>
      (
        window as unknown as {
          electron: {
            ipcRenderer: {
              invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
            }
          }
        }
      ).electron.ipcRenderer.invoke('download-browser-with-downloader', { engine }),
    { engine }
  )

test.describe('Playwright 浏览器下载窗口', () => {
  test('显示引擎并在完成后关闭', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: ElectronApplication | undefined
    try {
      app = await launchStandaloneMode(runtimeDir, 'browserAssistant', undefined, {
        extraEnv: { GEEKGEEKRUN_PLAYWRIGHT_DOWNLOAD_MOCK: '1' }
      })
      const assistant = await app.firstWindow({ timeout: 30_000 })
      await assistant.waitForLoadState('domcontentloaded')

      const invoke = invokeDownload(assistant, 'firefox')
      const downloadWindow = await waitForDownloadWindow(app)
      await expect(downloadWindow.getByText('正在下载 Playwright Firefox')).toBeVisible({
        timeout: 5_000
      })

      await expect(invoke).resolves.toContain('mock-firefox')
      await expect
        .poll(() => app!.windows().some((item) => item.url().includes(DOWNLOAD_WINDOW_HINT)), {
          timeout: 10_000,
          message: '等待下载窗口关闭'
        })
        .toBe(false)
    } finally {
      if (app) await closeApp(app)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })

  test('取消后窗口关闭且 IPC 拒绝', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: ElectronApplication | undefined
    try {
      app = await launchStandaloneMode(runtimeDir, 'browserAssistant', undefined, {
        extraEnv: { GEEKGEEKRUN_PLAYWRIGHT_DOWNLOAD_MOCK: '1' }
      })
      const assistant = await app.firstWindow({ timeout: 30_000 })
      await assistant.waitForLoadState('domcontentloaded')

      const invoke = assistant.evaluate(
        ({ engine }: { engine: string }) =>
          (
            window as unknown as {
              electron: {
                ipcRenderer: {
                  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
                }
              }
            }
          ).electron.ipcRenderer
            .invoke('download-browser-with-downloader', { engine })
            .then(
              () => 'resolved',
              (error) => `rejected:${String(error)}`
            ),
        { engine: 'webkit' }
      )
      const downloadWindow = await waitForDownloadWindow(app)
      await expect(downloadWindow.getByText('正在下载 Playwright WebKit')).toBeVisible({
        timeout: 5_000
      })

      await downloadWindow.close()
      await expect(invoke).resolves.toContain('rejected')
    } finally {
      if (app) await closeApp(app)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })
})
