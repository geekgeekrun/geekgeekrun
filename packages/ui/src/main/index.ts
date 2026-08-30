// 必须置于所有 import 之前：归一化运行时目录环境变量，早于任何会在加载期
// 读取/建立运行时目录的模块。
import './utils/bootstrap-runtime-dir'
import overrideConsole from './utils/overrideConsole'
import minimist from 'minimist'
import { runCommon } from './features/run-common'
import { launchDaemon } from './flow/OPEN_SETTING_WINDOW/launch-daemon'
import { app } from 'electron'

const isUiDev = process.env.NODE_ENV === 'development'
const enableLogToFile = process.env.GEEKGEEKRUN_ENABLE_LOG_TO_FILE === String(1)
if (isUiDev || enableLogToFile) {
  overrideConsole()
}
console.log('NODE_ENV:', process.env.NODE_ENV)

// 捕获未处理的 EPIPE 错误
process.on('uncaughtException', (err) => {
  if (err?.code === 'EPIPE' || err?.code === 'ERR_STREAM_DESTROYED') {
    return
  }
  throw err
})

console.log('argv:', process.argv)
const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
console.log('parsed commandline args:', commandlineArgs)

const runMode = commandlineArgs['mode']

// 独立助手模式安全网：所有窗口关闭后 app.quit()，防止进程挂起
const STANDALONE_MODES = new Set([
  'messageBox',
  'cookieAssistant',
  'browserAssistant',
  'llmConfig',
  'resumeEditor',
  'readNoReplyReminderLlmMock'
])
if (runMode && STANDALONE_MODES.has(runMode)) {
  app.on('window-all-closed', () => {
    app.quit()
  })
}

;(async () => {
  switch (runMode) {
    // #region internal use
    case 'geekAutoStartWithBossMain': {
      const { waitForProcessHandShakeAndRunAutoChat } = await import(
        './flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index'
      )
      waitForProcessHandShakeAndRunAutoChat()
      break
    }
    case 'downloadDependenciesForInit': {
      const { downloadDependenciesForInit } = await import('./flow/DOWNLOAD_DEPENDENCIES/index')
      downloadDependenciesForInit()
      break
    }
    case 'launchBossZhipinLoginPageWithPreloadExtension': {
      const { launchBossZhipinLoginPageWithPreloadExtension } = await import(
        './flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION'
      )
      launchBossZhipinLoginPageWithPreloadExtension()
      break
    }
    case 'launchBossSite': {
      const { launchBossSite } = await import('./flow/LAUNCH_BOSS_SITE')
      launchBossSite()
      break
    }
    case 'readNoReplyAutoReminderMain': {
      const { runEntry } = await import('./flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index')
      runEntry()
      break
    }
    case 'launchDaemon': {
      await import('./flow/LAUNCH_DAEMON')
      break
    }
    case 'messageBox': {
      // P5 standalone-assistant-modes: 独立弹窗模式。
      // 参数通过 --params-json 或 --param-file 传入（后者优先，由守护进程写临时文件）。
      // 窗口关闭后进程退出——UI 进程是一次性的。
      const { createMessageBoxWindow } = await import('./window/messageBoxWindow')
      type MessageBoxParams = import('./window/messageBoxWindow').MessageBoxParams
      let rawParams: Record<string, unknown>
      if (commandlineArgs['param-file']) {
        const fs = await import('node:fs')
        const raw = fs.readFileSync(String(commandlineArgs['param-file']), 'utf-8')
        rawParams = JSON.parse(raw)
      } else if (commandlineArgs['params-json']) {
        rawParams = JSON.parse(String(commandlineArgs['params-json']))
      } else {
        rawParams = { type: 'info', message: '消息框（测试）' }
      }
      const params: MessageBoxParams = {
        type: rawParams.type as MessageBoxParams['type'],
        message: String(rawParams.message ?? ''),
        detail: rawParams.detail != null ? String(rawParams.detail) : undefined,
        buttons: Array.isArray(rawParams.buttons)
          ? (rawParams.buttons as string[])
          : undefined
      }
      app.whenReady().then(() => {
        createMessageBoxWindow(params)
      })
      break
    }
    // --- P5 standalone-assistant-modes: 五个助手独立模式 ---
    case 'browserAssistant': {
      // 独立浏览器助手：选择/下载可用浏览器，窗口关闭后进程退出。
      // 可选参数：{ autoFind?: boolean } 由守护进程通过 --param-file 传入。
      const { createBrowserAssistantWindow } = await import('./window/browserAssistantWindow')
      let autoFind = false
      if (commandlineArgs['param-file']) {
        const fs = await import('node:fs')
        const raw = fs.readFileSync(String(commandlineArgs['param-file']), 'utf-8')
        const params = JSON.parse(raw) as { autoFind?: boolean }
        autoFind = !!params.autoFind
      }
      app.whenReady().then(() => {
        createBrowserAssistantWindow({ standalone: true }, { autoFind })
      })
      break
    }
    case 'cookieAssistant': {
      // 独立 Cookie 登录助手：打开 BOSS 直聘登录页采集 Cookie，窗口关闭后进程退出。
      const { createCookieAssistantWindow } = await import('./window/cookieAssistantWindow')
      app.whenReady().then(() => {
        createCookieAssistantWindow({ standalone: true })
      })
      break
    }
    case 'llmConfig': {
      // 独立 LLM 配置助手：配置大语言模型 API，窗口关闭后进程退出。
      const { createLlmConfigWindow } = await import('./window/llmConfigWindow')
      app.whenReady().then(() => {
        createLlmConfigWindow({ standalone: true })
      })
      break
    }
    case 'resumeEditor': {
      // 独立简历编辑助手：编辑简历内容，窗口关闭后进程退出。
      const { createResumeEditorWindow } = await import('./window/resumeEditorWindow')
      app.whenReady().then(() => {
        createResumeEditorWindow({ standalone: true })
      })
      break
    }
    case 'readNoReplyReminderLlmMock': {
      // 独立 LLM 测试助手：在已读不回场景下测试 LLM 回复效果，窗口关闭后进程退出。
      const { createReadNoReplyReminderLlmMockWindow } = await import(
        './window/readNoReplyReminderLlmMockWindow'
      )
      app.whenReady().then(() => {
        createReadNoReplyReminderLlmMockWindow({ standalone: true })
      })
      break
    }
    // #endregion

    // #region user entry
    case 'geekAutoStartWithBoss': {
      app.dock?.hide()
      await launchDaemon()
      const { isAlreadyRunning } = await runCommon({ mode: 'geekAutoStartWithBossMain' })
      if (isAlreadyRunning) {
        process.exit(0)
      }
      break
    }
    case 'readNoReplyAutoReminder': {
      app.dock?.hide()
      await launchDaemon()
      const { isAlreadyRunning } = await runCommon({ mode: 'readNoReplyAutoReminderMain' })
      if (isAlreadyRunning) {
        process.exit(0)
      }
      break
    }
    default: {
      globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'
      await launchDaemon()
      const { openSettingWindow } = await import('./flow/OPEN_SETTING_WINDOW/index')
      openSettingWindow()
      break
    }
    // #region
  }
})()
