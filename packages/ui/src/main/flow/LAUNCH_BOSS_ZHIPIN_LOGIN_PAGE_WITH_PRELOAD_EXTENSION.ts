import { requestMessageBox, requestBrowserAssistant } from '../features/ui-request-client.js'
import {
  mainWithPlaywright,
  loginEventBus
} from '@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension'
import {
  ensureEditThisCookie,
  editThisCookieExtensionPath
} from '@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension/utils.mjs'
import { pipeWriteRegardlessError } from './utils/pipe'
import fs from 'node:fs'
import { resolvePlaywrightBrowser } from './DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'

export const launchBossZhipinLoginPageWithPreloadExtension = async () => {
  process.on('disconnect', () => process.exit())
  let pipe: null | fs.WriteStream = null
  try {
    pipe = fs.createWriteStream(null, { fd: 3 })
  } catch {
    console.warn('pipe is not available')
  }
  pipeWriteRegardlessError(
    pipe,
    JSON.stringify({
      type: 'INITIALIZE_PUPPETEER'
    }) + '\r\n'
  )
  let resolution = await resolvePlaywrightBrowser()
  if (!resolution.browser && !resolution.needsDownload) {
    try {
      await requestBrowserAssistant({ autoFind: true })
    } catch (error) {
      //
    }
    resolution = await resolvePlaywrightBrowser()
  }
  if (resolution.needsDownload) {
    try {
      await requestMessageBox({
        type: 'error',
        message: '所选浏览器尚未安装',
        detail: '请先在浏览器助手中下载该浏览器，或改用 Chromium。'
      })
    } catch {
      // daemon 不可用时跳过弹窗，直接退出
    }
    process.exit(1)
    return
  }
  const browserExecutable = resolution.browser
  if (!browserExecutable) {
    try {
      await requestMessageBox({
        type: 'error',
        message: '未找到可用的浏览器',
        detail: '请重新运行本程序，按照提示安装、配置浏览器'
      })
    } catch {
      // daemon 不可用时跳过弹窗，直接退出
    }
    process.exit(1)
    return
  }

  loginEventBus.once('cookie-collected', (cookies) => {
    pipeWriteRegardlessError(
      pipe,
      JSON.stringify({
        type: 'BOSS_ZHIPIN_COOKIE_COLLECTED',
        cookies
      }) + '\r\n'
    )
  })
  // 预加载 EditThisCookie 扩展（本包「预加载扩展」的既有 UX；Chromium-only 便利项）。
  // 失败不致命——自动采集用 context.cookies()，不依赖该扩展。
  let enableExtensions: string[] = []
  try {
    await ensureEditThisCookie()
    enableExtensions = [editThisCookieExtensionPath]
  } catch (err) {
    console.error('EditThisCookie 扩展准备失败，将不加载扩展继续', err)
  }

  // 仅走 Playwright；引擎与路径来自同一份记录/偏好，子进程自行解析。
  mainWithPlaywright({
    browserType: resolution.engine,
    executablePath: browserExecutable.executablePath,
    enableExtensions
  })
}
