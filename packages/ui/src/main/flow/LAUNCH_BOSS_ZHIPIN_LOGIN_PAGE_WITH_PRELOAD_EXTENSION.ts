import { app } from 'electron'
import { requestMessageBox } from '../features/ui-request-client.js'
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
import { getLastUsedAndAvailableBrowser } from './DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { configWithBrowserAssistant } from '../features/config-with-browser-assistant'

export const launchBossZhipinLoginPageWithPreloadExtension = async () => {
  process.on('disconnect', () => app.exit())
  app.dock?.hide()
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
  let browserExecutable = await getLastUsedAndAvailableBrowser()
  if (!browserExecutable) {
    try {
      await configWithBrowserAssistant({ autoFind: true })
    } catch (error) {
      //
    }
    browserExecutable = await getLastUsedAndAvailableBrowser()
  }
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
    app.exit(1)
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

  // 仅走 Playwright（Chromium），复用用户已装浏览器（executablePath），不再用 Puppeteer/initPuppeteer。
  // Firefox 打包内支持留待「浏览器管理」变更。
  // 注意：getLastUsedAndAvailableBrowser() 返回 BrowserInfo 对象，需取其 executablePath 字符串。
  mainWithPlaywright({
    browserType: 'chromium',
    executablePath: browserExecutable.executablePath,
    enableExtensions
  })
}
