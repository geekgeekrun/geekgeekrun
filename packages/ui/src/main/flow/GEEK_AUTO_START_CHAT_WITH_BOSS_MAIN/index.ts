import DingtalkPlugin from '@geekgeekrun/dingtalk-plugin/index.mjs'
import {
  confirmBrowserLaunchRetry,
  requestMessageBox,
  requestBrowserAssistant,
  requestLlmConfig
} from '../../features/ui-request-client.js'
import { SyncHook, AsyncSeriesHook, AsyncSeriesBailHook } from 'tapable'
import {
  migrateBossConfigFile,
  readConfigFile,
  getPublicDbFilePath
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
// import { pipeWriteRegardlessError } from '../utils/pipe'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import attachListenerForKillSelfOnParentExited from '../../utils/attachListenerForKillSelfOnParentExited'
import { exitWithReason } from '@geekgeekrun/utils/exit-report.mjs'
import { checkIsResumeContentValid, type ResumeEntry } from '../../../common/utils/resume'
import { readEnabledResumes } from '../../features/resumeEditor/library'

/** 本任务派生的浏览器的关闭器；浏览器起来之后才有值。 */
let ownBrowserCloser: (() => void | Promise<void>) | null = null
import minimist from 'minimist'
import SqlitePluginModule from '@geekgeekrun/sqlite-plugin'
import gtag, { getUiAnalyticsClient } from '../../utils/gtag'
import { getRunCounters } from '@geekgeekrun/utils/analytics/default-client.mjs'
import { randomUUID } from 'node:crypto'
import GtagPlugin from '../../utils/gtag/GtagPlugin'
import { connectToDaemon, sendToDaemon } from '../OPEN_SETTING_WINDOW/connect-to-daemon'
// import { PeriodPushCurrentPageScreenshotPlugin } from '../../utils/screenshot'
import { checkShouldExit } from '../../utils/worker'
import { CookieInvalidHandlePlugin } from '../../features/cookie-invalid-handle-plugin'
import { registerIdleTracking } from '../../features/idle-hooks'
import { resolveMainLoopTerminalReason } from '../../features/main-loop-error'
import SageTimeGuiPlugin from '../../features/sage-time-gui-plugin'
import { resolveChromiumBrowser } from '../DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import {
  DAEMON_HANDSHAKE_PING_TIMEOUT_MS,
  waitForDaemonHandshake
} from '../../features/daemon-handshake'
const { default: SqlitePlugin } = SqlitePluginModule

// 读取任何配置之前先完成 boss.json 版本迁移与共享配置退役合并。
migrateBossConfigFile()

const rerunInterval = (() => {
  let v = Number(process.env.MAIN_BOSSGEEKGO_RERUN_INTERVAL)
  if (isNaN(v)) {
    v = 5000
  }

  return v
})()

const { groupRobotAccessToken: dingTalkAccessToken } = readConfigFile('dingtalk.json')

const initPlugins = async (hooks) => {
  new DingtalkPlugin(dingTalkAccessToken).apply(hooks)
  new SqlitePlugin(getPublicDbFilePath()).apply(hooks)
  new GtagPlugin().apply(hooks)
  // new PeriodPushCurrentPageScreenshotPlugin().apply(hooks)
  new CookieInvalidHandlePlugin().apply(hooks)
  // 需要先从守护进程取回上一次的摸鱼运行态，因此是异步的；
  // 必须等它完成再进入 mainLoop，否则第一个计数点会按 0 开始。
  await new SageTimeGuiPlugin().apply(hooks)
}

const runRecordId = minimist(process.argv.slice(2))['run-record-id'] ?? null

/**
 * 配了 AI 职位筛选 Prompt 时，启动前确认 `llm.json` 有可用模型。
 * 没有就拉起独立的 LLM 配置助手；用户保存/关闭后重新读一遍。
 * 仍然不可用则由调用方以 LLM_UNAVAILABLE 终止。
 */
async function ensureLlmConfigForPromptFilter(): Promise<boolean> {
  const bossConfig = readConfigFile('boss.json') ?? {}
  if (bossConfig.jobFilterMatchType !== 'ai') return true

  const rawPrompt = bossConfig.jobFilterLlmPrompt
  const prompt = typeof rawPrompt === 'string' ? rawPrompt.trim() : ''
  if (!prompt) {
    try {
      await requestMessageBox({
        type: 'warning',
        message: 'AI 匹配模式需要填写 Prompt',
        detail:
          '请在“职位列表筛选条件”的「AI 匹配」标签页填写 Prompt，' +
          '或切回「字符串/正则匹配」后重新运行。'
      })
    } catch {
      // 弹窗不可用也必须终止，否则会静默使用旧规则
    }
    return false
  }

  // 勾选「使用简历进行匹配」但没有任何有效简历时，这个选项实际上没有可用的输入。
  // 不因此阻断求职：继续运行，只是本次不携带简历（prompt-only 匹配）。
  // 保留 boss.json 的原勾选，用户补全简历后下次运行会自然生效。
  if (bossConfig.jobFilterUseResume === true) {
    let enabledResumes: ResumeEntry[] = []
    try {
      enabledResumes = readEnabledResumes()
    } catch {
      enabledResumes = []
    }
    const hasValidResume = enabledResumes.some((entry) =>
      Boolean(checkIsResumeContentValid(entry))
    )
    if (!hasValidResume) {
      console.warn(
        '[resume] 已勾选“使用简历进行匹配”，但没有有效简历（第一条工作经历公司名 + 第一条项目经历项目名）；本次将不使用简历，继续运行'
      )
    }
  }

  const { hasUsableLlmConfig } = await import(
    '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
  )
  const isUsable = () => hasUsableLlmConfig(readConfigFile('llm.json'))

  if (isUsable()) return true

  try {
    await requestLlmConfig()
  } catch {
    // 守护进程不可用时无法拉起配置窗口，下面统一报错
  }
  if (isUsable()) return true

  try {
    await requestMessageBox({
      type: 'warning',
      message: 'AI 职位筛选需要先配置大语言模型',
      detail:
        '当前选择的是 AI 匹配，但“大语言模型设置”里没有可用配置。\n' +
        '请填写 API 地址、模型名与密钥后重新运行；或切回「字符串/正则匹配」。'
    })
  } catch {
    // 弹窗不可用也不能继续——否则筛选会静默失效
  }
  return false
}

/**
 * 配置页会阻止保存 `expectSalaryTypeList: []`，但用户可能手改 boss.json。
 * 显式空数组意味着「一种计薪方式都不投」，不能静默跑完一轮什么都不做。
 */
async function ensureSalaryConfigValid(): Promise<boolean> {
  const bossConfig = readConfigFile('boss.json') ?? {}
  if (
    Array.isArray(bossConfig.expectSalaryTypeList) &&
    bossConfig.expectSalaryTypeList.length === 0
  ) {
    try {
      await requestMessageBox({
        type: 'warning',
        message: '至少选择一种计薪方式',
        detail:
          'boss.json 的 expectSalaryTypeList 为空。请在自动开聊配置页的「薪资」区' +
          '勾选至少一种计薪方式后再运行。'
      })
    } catch {
      // 弹窗不可用也必须终止，否则会静默地一个职位都不投
    }
    return false
  }
  return true
}

const runSummary = {
  jobs_scanned: 0,
  jobs_matched: 0,
  jobs_mismatched: 0,
  jobs_unknown: 0,
  chat_attempted: 0,
  chat_started: 0,
  chat_failed: 0,
  marked_not_suit: 0
}
const autoChatRunId = process.env.GEEKGEEKRUN_RUN_ID || randomUUID()
let autoChatSummaryReported = false
function reportAutoChatSummary() {
  if (autoChatSummaryReported) return
  autoChatSummaryReported = true
  try {
    const llm = getRunCounters()
    getUiAnalyticsClient().track('run_summary', {
      run_id: autoChatRunId,
      worker_mode: 'geekAutoStartWithBossMain',
      ...runSummary,
      llm_requests: llm.llm_requests,
      llm_cache_hits: llm.llm_cache_hits
    })
  } catch {
    // 埋点失败不影响任务收尾
  }
}
process.once('exit', () => {
  try { reportAutoChatSummary() } catch { /* exit 阶段不再抛错 */ }
})

const finishWithReason = async (reason: string, opts?: Parameters<typeof exitWithReason>[1]) => {
  reportAutoChatSummary()
  return exitWithReason(reason, opts)
}

const runAutoChat = async () => {
  if (!(await ensureSalaryConfigValid())) {
    await finishWithReason('USER_STOPPED')
    return
  }
  if (!(await ensureLlmConfigForPromptFilter())) {
    await finishWithReason('LLM_UNAVAILABLE')
    return
  }
  let browserExecutable = await resolveChromiumBrowser()
  if (!browserExecutable) {
    try {
      await requestBrowserAssistant({ autoFind: true })
    } catch (error) {
      // daemon 不可用或 spawn 失败——放弃
    }
    browserExecutable = await resolveChromiumBrowser()
  }
  if (!browserExecutable) {
    try {
      await requestMessageBox({
        type: 'error',
        message: '未找到可用的浏览器',
        detail: '请重新运行本程序，按照提示安装、配置浏览器'
      })
    } catch {
      // daemon 不可用时跳过弹窗
    }
    sendToDaemon({
      type: 'worker-to-gui-message',
      workerId: process.env.GEEKGEEKRUND_WORKER_ID,
      data: {
        type: 'prerequisite-step-by-step-check',
        step: {
          id: 'puppeteer-executable-check',
          status: 'rejected'
        },
        runRecordId
      }
    })
    await finishWithReason('BROWSER_NOT_FOUND', { exit: (n) => process.exit(n) })
    return
  }
  sendToDaemon({
    type: 'worker-to-gui-message',
    workerId: process.env.GEEKGEEKRUND_WORKER_ID,
    data: {
      type: 'prerequisite-step-by-step-check',
      step: {
        id: 'puppeteer-executable-check',
        status: 'fulfilled'
      },
      runRecordId
    }
  })
  const {
    mainLoop,
    closeBrowserWindow,
    autoStartChatEventBus,
    setBrowserLaunchExhaustedHandler
  } = await import('@geekgeekrun/geek-auto-start-chat-with-boss/index.mjs')
  // 浏览器启动退避用尽时问用户一句（弹窗由守护进程派生独立 UI 进程）：
  // 「继续」= 清零重来一轮；「中止」= 以 USER_REFUSED_CONTINUE 终态退出。
  setBrowserLaunchExhaustedHandler(confirmBrowserLaunchRetry)
  // 供失联收尾使用：守护进程被强杀时没人来做进程组清理，任务得自己关掉浏览器
  ownBrowserCloser = closeBrowserWindow
  process.on('disconnect', async () => {
    await closeBrowserWindow()
    reportAutoChatSummary()
    process.exit(0)
  })

  const hooks = {
    // 浏览器真的能打开测试页才算初始化成功；这个钩子在通过之后触发，
    // 用来把「浏览器初始化测试页面访问」这一步点亮。
    browserInitTestPassed: new SyncHook(),
    browserLaunched: new SyncHook(['browser']),
    pageGotten: new SyncHook(['page']),
    pageLoaded: new SyncHook(),
    cookieWillSet: new AsyncSeriesHook(['cookies']),
    userInfoResponse: new AsyncSeriesHook(['userInfo']),
    mainFlowWillLaunch: new AsyncSeriesHook(['args']),
    jobDetailIsGetFromRecommendList: new AsyncSeriesHook(['userInfo']),
    newChatWillStartup: new AsyncSeriesHook(['positionInfoDetail']),
    newChatStartup: new AsyncSeriesHook(['positionInfoDetail', 'chatRunningContext']),
    jobMarkedAsNotSuit: new AsyncSeriesHook(['positionInfoDetail', 'markDetail']),
    jobMatchedWithLlm: new AsyncSeriesHook(['matchContext']),
    noPositionFoundForCurrentJob: new SyncHook(),
    noPositionFoundAfterTraverseAllJob: new SyncHook(),
    /** 整轮遍历结束。返回值若为数字，主循环用它作为本轮等待时长（见 idle-tracker） */
    traversalCompleted: new SyncHook(),
    /** 连续多轮没有新职位时触发（宿主已去重），由钉钉插件订阅 */
    idleDetected: new SyncHook(['message']),
    errorEncounter: new SyncHook(['errorInfo']),
    encounterEmptyRecommendJobList: new AsyncSeriesHook(['args']),
    sageTimeEnter: new AsyncSeriesHook(['args']),
    sageTimeExit: new AsyncSeriesHook(['args']),
    /** 每次请求计数（未进入摸鱼时也会触发），界面据此画进度条 */
    sageTimeProgress: new AsyncSeriesHook(['state']),
    /** 摸鱼等待期间轮询「用户是否点了立即结束」；返回 true 则提前结束本次暂停 */
    sageTimeSkipCheck: new AsyncSeriesBailHook(['args'])
  }
  hooks.jobDetailIsGetFromRecommendList.tap('AnalyticsRunSummary', () => {
    runSummary.jobs_scanned += 1
  })
  hooks.jobMatchedWithLlm.tap('AnalyticsRunSummary', (ctx: unknown) => {
    const status = (ctx as { status?: string } | null | undefined)?.status
    if (status === 'match') runSummary.jobs_matched += 1
    else if (status === 'mismatch') runSummary.jobs_mismatched += 1
    else runSummary.jobs_unknown += 1
  })
  hooks.newChatWillStartup.tap('AnalyticsRunSummary', () => {
    runSummary.chat_attempted += 1
  })
  hooks.newChatStartup.tap('AnalyticsRunSummary', () => {
    runSummary.chat_started += 1
  })
  hooks.jobMarkedAsNotSuit.tap('AnalyticsRunSummary', () => {
    runSummary.marked_not_suit += 1
  })
  hooks.browserInitTestPassed.tap('ReportBrowserInitTestStep', () => {
    sendToDaemon({
      type: 'worker-to-gui-message',
      workerId: process.env.GEEKGEEKRUND_WORKER_ID,
      data: {
        type: 'prerequisite-step-by-step-check',
        step: {
          id: 'browser-init-test',
          status: 'fulfilled'
        },
        runRecordId
      }
    })
  })
  // 空转追踪：连续多轮没有新开聊/标记时提示一次、并放慢整轮之间的重扫。
  // 不退出——BOSS 会陆续推新职位，挂一整晚的本意就是等它们。
  registerIdleTracking(hooks)

  await initPlugins(hooks)

  gtag('run_auto_chat_with_boss_main_ready')

  autoStartChatEventBus.once('LOGIN_STATUS_INVALID', () => {
  })

  while (true) {
    try {
      await mainLoop(hooks, { executablePath: browserExecutable.executablePath })
    } catch (err) {
      if (err instanceof Error) {
        // 浏览器启动的退避已经用尽——不能再落回外层的「睡 5 秒重来」，
        // 那正是改动前无限重试的来源。两种收场都要上报终态原因后退出：
        // - BROWSER_LAUNCH_FAILED：问不到用户（或没有征询入口），自动放弃；
        // - USER_REFUSED_CONTINUE：用户在中止/继续的弹窗里选了「中止执行」。
        const launchExitCode = (err as Error & { code?: string }).code
        if (launchExitCode === 'BROWSER_LAUNCH_FAILED' || launchExitCode === 'USER_REFUSED_CONTINUE') {
          const detail = (err as Error & { detail?: Record<string, unknown> }).detail
          await finishWithReason(launchExitCode, { detail })
          break
        }
        // 额度用尽：当天再试也不会成功，按终态退出（守护进程会发终态通知）。
        // 以前是睡一小时后软重启，一夜每小时重开一次浏览器却没有终止点。
        const terminalReason = resolveMainLoopTerminalReason(err.message)
        if (terminalReason) {
          await finishWithReason(terminalReason)
          break
        }
        if (launchExitCode === 'LLM_UNAVAILABLE') {
          try {
            await requestMessageBox({
              type: 'error',
              message: 'AI 职位筛选失败，任务已停止',
              detail:
                `${err.message}\n\n` +
                '已重试 2 次。请检查大语言模型配置、网络或服务商状态。'
            })
          } catch {
            // 弹窗不可用时至少把原因写进退出报告
          }
          await finishWithReason('LLM_UNAVAILABLE', { detail: { message: err.message } })
          break
        }
        if (err.message.includes('LOGIN_STATUS_INVALID')) {
          try {
            await requestMessageBox({
              type: 'error',
              message: '登录状态无效',
              detail: '请重新登录BOSS直聘'
            })
          } catch {
            // daemon 不可用时跳过弹窗
          }
          await finishWithReason('LOGIN_STATUS_INVALID')
          break
        }
        if (err.message.includes('ERR_INTERNET_DISCONNECTED')) {
          await finishWithReason('ERR_INTERNET_DISCONNECTED')
          break
        }
        if (err.message.includes('ACCESS_IS_DENIED')) {
          await finishWithReason('ACCESS_IS_DENIED')
          break
        }
        if (err.message.includes(`Could not find Chrome`) || err.message.includes(`no executable was found`)) {
          await finishWithReason('BROWSER_NOT_FOUND')
          break
        }
      }
      await closeBrowserWindow?.()
      console.error(err)
      const shouldExit = await checkShouldExit()
      if (shouldExit) {
        reportAutoChatSummary()
        process.exit(0)
        return
      }
      console.log(
        `[Run core main] An internal error is caught, and browser will be restarted in ${rerunInterval}ms.`
      )
      await sleep(rerunInterval)
    }
  }
}

export const waitForProcessHandShakeAndRunAutoChat = async () => {
  try {
    await waitForDaemonHandshake({
      connect: connectToDaemon,
      ping: () =>
        sendToDaemon(
          {
            type: 'ping'
          },
          {
            needCallback: true,
            timeout: DAEMON_HANDSHAKE_PING_TIMEOUT_MS
          }
        )
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[worker] 守护进程握手失败，任务终止', err)
    // 先让界面把第一步标成失败，再上报终态退出原因；否则浮层会一直转圈。
    sendToDaemon(
      {
        type: 'worker-to-gui-message',
        workerId: process.env.GEEKGEEKRUND_WORKER_ID,
        data: {
          type: 'prerequisite-step-by-step-check',
          step: {
            id: 'worker-launch',
            status: 'rejected'
          },
          runRecordId
        }
      },
      { timeout: DAEMON_HANDSHAKE_PING_TIMEOUT_MS }
    )
    await finishWithReason('DAEMON_HANDSHAKE_FAILED', {
      message: '任务无法连接守护进程，请重启应用后再试',
      detail: { error: message },
      exit: (n) => process.exit(n)
    })
    return
  }

  sendToDaemon(
    {
      type: 'worker-to-gui-message',
      workerId: process.env.GEEKGEEKRUND_WORKER_ID,
      data: {
        type: 'prerequisite-step-by-step-check',
        step: {
          id: 'worker-launch',
          status: 'fulfilled'
        },
        runRecordId
      }
    },
    { timeout: DAEMON_HANDSHAKE_PING_TIMEOUT_MS }
  )
  runAutoChat()
}

attachListenerForKillSelfOnParentExited({
  // 失联自杀前先关掉本任务派生的浏览器，否则留下的是一个谁都不认领的 Chromium
  onBeforeExit: () => {
    ownBrowserCloser?.()
  }
})
