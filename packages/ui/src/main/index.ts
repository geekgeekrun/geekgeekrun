// 必须置于所有 import 之前：归一化运行时目录环境变量，早于任何会在加载期
// 读取/建立运行时目录的模块。
import './utils/bootstrap-runtime-dir'
// 无界面的进程不该在 macOS 的 Dock 里冒图标——越早藏闪得越短，所以紧跟在运行时目录之后
// 其余一切之前。判据与原因见该模块。
import './utils/hide-dock-if-headless'
import overrideConsole from './utils/overrideConsole'
import minimist from 'minimist'
import { isKnownWorkerMode } from '@geekgeekrun/protocol/worker-modes.mjs'
import { runCommon } from './features/run-common'
import { launchDaemon } from './flow/OPEN_SETTING_WINDOW/launch-daemon'
import { app } from 'electron'
import { prepareStandaloneProcess } from './features/standalone-bootstrap'
import { startWorkerHeartbeat } from './utils/worker-heartbeat'
import { installUnexpectedQuitGuard } from './utils/unexpected-quit-guard'
import { isUninstallRequested, runUninstallPreProcess } from './features/uninstall-pre-process'
import { initUiAnalytics, shutdownUiAnalytics } from './utils/gtag'
import { applyNativeThemeFromAppearance } from './utils/appearance-theme'

const isUiDev = process.env.NODE_ENV === 'development'
const enableLogToFile = process.env.GEEKGEEKRUN_ENABLE_LOG_TO_FILE === String(1)
if (isUiDev || enableLogToFile) {
  overrideConsole()
}
console.log('NODE_ENV:', process.env.NODE_ENV)

console.log('argv:', process.argv)
const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
console.log('parsed commandline args:', commandlineArgs)

const runMode = commandlineArgs['mode']
const isWorkerProcess = isKnownWorkerMode(runMode)
const analyticsClient = initUiAnalytics({
  processRole: isWorkerProcess ? 'worker' : 'ui',
  uiMode: isWorkerProcess ? undefined : runMode || 'default',
  workerMode: isWorkerProcess ? runMode : undefined,
  parentRole: isWorkerProcess ? 'daemon' : undefined
})

// 捕获未处理的 EPIPE 错误（共享遥测客户端已先安装上报监听）
process.on('uncaughtException', (err) => {
  if (err?.code === 'EPIPE' || err?.code === 'ERR_STREAM_DESTROYED') {
    return
  }
  throw err
})

let analyticsQuitStarted = false
app.on('before-quit', (event) => {
  if (analyticsQuitStarted) return
  analyticsQuitStarted = true
  event.preventDefault()
  void shutdownUiAnalytics(isWorkerProcess ? 'normal' : 'user_quit', 1000).finally(() => {
    app.quit()
  })
})
void analyticsClient

// 独立助手模式的进程级引导：注册公共 IPC + 所有窗口关闭后退出。
// 模式清单与守护进程**共用同一份**（protocol），避免两侧各写一遍而漂移——
// 守护进程据同一份校验界面请求的 mode 入参。
prepareStandaloneProcess(runMode)

// 应用启动即按持久化镜像恢复原生深浅色（标题栏/菜单/系统配色），须早于第一个窗口创建。
if (!isWorkerProcess) {
  void app.whenReady().then(() => {
    applyNativeThemeFromAppearance()
  })
}

// 若本进程是守护进程派生的任务，开始上报心跳。靠环境变量自选，不枚举 mode——
// 新增任务类型时不必记得再加一条。非任务进程这里什么也不做。
startWorkerHeartbeat()

// 若本进程是守护进程派生的任务：不是自己决定的退出（信号、关机……）不能以 0 退出，
// 否则会被记成「正常退出」且不重启。**不认具体信号**，原因见该模块头注释。
installUnexpectedQuitGuard(app)
;(async () => {
  // 安装器预卸载：必须在任何窗口、单实例锁、守护进程与 --mode 分发之前处理。
  if (isUninstallRequested(process.argv, isUiDev)) {
    await runUninstallPreProcess()
    return
  }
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
      // 旧入口：默认启动路径已改为 ELECTRON_RUN_AS_NODE + 守护进程包 CLI 入口。
      // 保留一个版本用于回滚与排障，不要在新代码里依赖它。
      await import('./flow/LAUNCH_DAEMON')
      break
    }
    case 'messageBox': {
      const { runMessageBoxStandalone } = await import('./features/messageBox/standalone')
      runMessageBoxStandalone()
      break
    }
    // --- P5 standalone-assistant-modes: 五个助手独立模式 ---
    case 'browserAssistant': {
      const { runBrowserAssistantStandalone } = await import(
        './features/browserAssistant/standalone'
      )
      runBrowserAssistantStandalone()
      break
    }
    case 'cookieAssistant': {
      const { runCookieAssistantStandalone } = await import('./features/cookieAssistant/standalone')
      runCookieAssistantStandalone()
      break
    }
    case 'llmConfig': {
      // 独立 LLM 配置助手：配置大语言模型 API，窗口关闭后进程退出。
      const { runLlmConfigStandalone } = await import('./features/llmConfig/standalone')
      runLlmConfigStandalone()
      break
    }
    case 'resumeEditor': {
      // 独立简历编辑助手：编辑简历内容，窗口关闭后进程退出。
      const { runResumeEditorStandalone } = await import('./features/resumeEditor/standalone')
      runResumeEditorStandalone()
      break
    }
    case 'readNoReplyReminderLlmMock': {
      // 独立 LLM 测试助手：在已读不回场景下测试 LLM 回复效果，窗口关闭后进程退出。
      const { runReadNoReplyReminderLlmMockStandalone } = await import(
        './features/readNoReplyReminderLlmMock/standalone'
      )
      runReadNoReplyReminderLlmMockStandalone()
      break
    }
    // #endregion

    // #region user entry
    case 'geekAutoStartWithBoss': {
      await launchDaemon()
      const { isAlreadyRunning } = await runCommon({ mode: 'geekAutoStartWithBossMain' })
      if (isAlreadyRunning) {
        process.exit(0)
      }
      break
    }
    case 'readNoReplyAutoReminder': {
      await launchDaemon()
      const { isAlreadyRunning } = await runCommon({ mode: 'readNoReplyAutoReminderMain' })
      if (isAlreadyRunning) {
        process.exit(0)
      }
      break
    }
    default: {
      globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'
      // 窗口先出：守护进程由 openSettingWindow 在窗口创建后后台拉起，
      // 真实启动状态由渲染层的 BootstrapSplash 呈现。
      const { openSettingWindow } = await import('./flow/OPEN_SETTING_WINDOW/index')
      openSettingWindow()
      break
    }
    // #region
  }
})().catch((err) => {
  // 整个入口是一个 async IIFE，此前没有拒绝处理——任何一步抛错都是 unhandled
  // rejection（Node 15+ 默认让进程崩，且崩得没有任何可读信息）。
  // 这里至少把原因打出来：这些分支大多依赖守护进程可达，而那是会失败的。
  console.error(`[main] 启动模式 ${runMode ?? '(默认)'} 失败:`, err)
  process.exitCode = 1
})
