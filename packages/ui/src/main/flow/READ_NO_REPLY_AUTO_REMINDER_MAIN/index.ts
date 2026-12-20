import { bootstrap, launchBoss } from './bootstrap'
import { MsgStatus, type ReminderChatListItem } from './types'
import {
  readBossInfoFromPage,
  readChatListFromPage,
  readConversationFromPage,
  readHistoryMessagesFromPage,
  readSelectedFriendFromPage,
  readUserInfoFromPage
} from './page-readers.mjs'
import type { Browser, BrowserContext, Page } from 'playwright'
import { getGptContent, sendLookForwardReplyEmotion, sendMessage } from './boss-operation'
import { sleep, sleepWithRandomDelay } from '@geekgeekrun/utils/sleep.mjs'
import {
  createBrowserLaunchBackoff,
  launchWithBackoff,
  markBrowserLaunchInitialized,
  resolveBrowserLaunchRetryOptions
} from '@geekgeekrun/utils/browser-launch-backoff.mjs'
import { launchBrowserWithInitTest } from '@geekgeekrun/utils/browser-init-test.mjs'
import { waitForPage } from '@geekgeekrun/utils/playwright/wait.mjs'
import { toAppCookieList } from '@geekgeekrun/utils/playwright/cookie.mjs'
import {
  confirmBrowserLaunchRetry,
  requestMessageBox,
  requestBrowserAssistant,
  requestCookieAssistant
} from '../../features/ui-request-client.js'
import { migrateBossConfigFile, readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { ChatMessageRecord } from '@geekgeekrun/sqlite-plugin/dist/entity/ChatMessageRecord'
import {
  saveChatMessageRecord,
  getJobHireStatusRecord,
  saveJobHireStatusRecord
} from '@geekgeekrun/sqlite-plugin/dist/handlers'
import {
  writeStorageFile,
  readStorageFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { BossInfo } from '@geekgeekrun/sqlite-plugin/dist/entity/BossInfo'
import { messageForSaveFilter } from '../../../common/utils/chat-list'
import {
  OPEN_CONTENT_SOURCE,
  RECHAT_CONTENT_SOURCE,
  RECHAT_LLM_FALLBACK
} from '../../../common/enums/auto-start-chat'
import gtag, { getUiAnalyticsClient } from '../../utils/gtag'
import { getRunCounters } from '@geekgeekrun/utils/analytics/default-client.mjs'
import { randomUUID } from 'node:crypto'
import { JobHireStatus } from '@geekgeekrun/sqlite-plugin/dist/enums'
import dayjs from 'dayjs'
import cheerio from 'cheerio'
import { connectToDaemon, sendToDaemon } from '../OPEN_SETTING_WINDOW/connect-to-daemon'
import {
  DAEMON_HANDSHAKE_PING_TIMEOUT_MS,
  waitForDaemonHandshake
} from '../../features/daemon-handshake'
// import { pushCurrentPageScreenshot, SCREENSHOT_INTERVAL_MS } from '../../utils/screenshot'
import { checkShouldExit } from '../../utils/worker'
import minimist from 'minimist'
import { checkCookieListFormat } from '../../../common/utils/cookie'
import { exitWithReason } from '@geekgeekrun/utils/exit-report.mjs'
import { resolveChromiumBrowser } from '../DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import { DEFAULT_CONSTANT_OPEN_CONTENT_SEGS } from '../../../common/constant'

// 读取任何配置之前先完成 boss.json 版本迁移与共享配置退役合并。
migrateBossConfigFile()

const throttleIntervalMinutes =
  readConfigFile('boss.json').autoReminder?.throttleIntervalMinutes ?? 10
const rechatLimitDay = readConfigFile('boss.json').autoReminder?.rechatLimitDay ?? 21
const recentMessageQuantityForLlm =
  readConfigFile('boss.json').autoReminder?.recentMessageQuantityForLlm ?? 8
const rechatContentSource =
  readConfigFile('boss.json').autoReminder?.rechatContentSource ??
  RECHAT_CONTENT_SOURCE.LOOK_FORWARD_EMOTION
const rechatLlmFallback =
  readConfigFile('boss.json').autoReminder?.rechatLlmFallback ??
  RECHAT_LLM_FALLBACK.SEND_LOOK_FORWARD_EMOTION

const expectJobTypeRegExpStr =
  readConfigFile('boss.json').expectJobTypeRegExpStr ?? ''
const onlyRemindBossWithExpectJobType =
  readConfigFile('boss.json').autoReminder?.onlyRemindBossWithExpectJobType ??
  !!expectJobTypeRegExpStr

const blockCompanyNameRegExpStr =
  readConfigFile('boss.json').blockCompanyNameRegExpStr ?? ''

const blockCompanyNameRegExp = (() => {
  if (!blockCompanyNameRegExpStr?.trim()) {
    return null
  }
  try {
    return new RegExp(blockCompanyNameRegExpStr, 'im')
  } catch {
    return null
  }
})()
const onlyRemindBossWithoutBlockCompanyName =
  readConfigFile('boss.json').autoReminder?.onlyRemindBossWithoutBlockCompanyName ??
  !!blockCompanyNameRegExp

const openContentSource =
  readConfigFile('boss.json').autoReminder?.openContentSource ??
  OPEN_CONTENT_SOURCE.CONSTANT_CONTENT
const constantOpenContent = (() => {
  let constantOpenContent = readConfigFile('boss.json').autoReminder?.constantOpenContent ?? ''
  if (constantOpenContent?.trim?.()) {
    return constantOpenContent
  } else {
    if (rechatContentSource === RECHAT_CONTENT_SOURCE.GEMINI_WITH_CHAT_CONTEXT) {
      constantOpenContent = DEFAULT_CONSTANT_OPEN_CONTENT_SEGS.join(`；`)
    } else {
      constantOpenContent = DEFAULT_CONSTANT_OPEN_CONTENT_SEGS[0]
    }
  }
  return constantOpenContent
})()

export const pageMapByName: {
  boss?: Page | null
} = {}

// async function periodPushCurrentPageScreenshot () {
//   try {
//     if (pageMapByName.boss?.isClosed()) {
//       return
//     }
//     const shouldExit = await checkShouldExit()
//     if (shouldExit) {
//       return
//     }
//     try {
//       await pushCurrentPageScreenshot(pageMapByName.boss)
//     }
//     catch (err) {
//       if (err?.message?.includes(`PAGE_CLOSED`)) {
//         return
//       }
//     }
//     setTimeout(periodPushCurrentPageScreenshot, SCREENSHOT_INTERVAL_MS)
//   }
//   catch {}
// }

// periodPushCurrentPageScreenshot()

async function saveCurrentChatRecord(page) {
  const userInfo = await page.evaluate(readUserInfoFromPage)
  const bossInfo = await page.evaluate(readBossInfoFromPage)
  if (!userInfo || !bossInfo) return

  const ds = null as any
  // save boss info
  const bossInfoRepository = ds.getRepository(BossInfo)
  let targetBossInfo = await bossInfoRepository.findOneBy({
    encryptBossId: bossInfo.encryptBossId
  })
  if (!targetBossInfo) {
    targetBossInfo = new BossInfo()
    Object.assign(targetBossInfo, {
      encryptBossId: bossInfo.encryptBossId,
      name: bossInfo.name,
      title: bossInfo.title,
      date: new Date()
    })
    await bossInfoRepository.save(targetBossInfo)
  }

  const rawChatRecordList =
    (await page.evaluate(readHistoryMessagesFromPage))?.filter((msg) =>
      ['received', 'sent'].includes(msg.style ?? '')
    ) ?? []
  const chatRecordList = rawChatRecordList.map((it) => {
    const mappedItem = {} as InstanceType<typeof ChatMessageRecord>
    mappedItem.mid = it.mid
    mappedItem.encryptFromUserId =
      it.style === 'sent'
        ? userInfo.encryptUserId
        : it.style === 'received'
          ? bossInfo.encryptBossId
          : ''
    mappedItem.encryptToUserId =
      it.style === 'sent'
        ? bossInfo.encryptBossId
        : it.style === 'received'
          ? userInfo.encryptUserId
          : ''
    mappedItem.style = it.style
    mappedItem.type = it.type
    mappedItem.time = it.time ? new Date(it.time) : null
    mappedItem.text = it.text
    if (it.type === 'image') {
      mappedItem.imageUrl = it.image?.originImage?.url
      mappedItem.imageHeight = it.image?.originImage?.url?.height
      mappedItem.imageWidth = it.image?.originImage?.url?.width
    }

    return mappedItem
  })

  await saveChatMessageRecord(ds, chatRecordList)
}

async function checkJobIsClosed() {
  const conversation = await pageMapByName.boss!.evaluate(readConversationFromPage)
  const encryptJobId = conversation?.encryptJobId
  if (!encryptJobId) {
    return false
  }
  let isJobClosed = false
  let record = await getJobHireStatusRecord(null, encryptJobId)
  // not seen before, or last seen more than 6 hours ago
  // fetch new status
  if (
    !record ||
    (record.hireStatus === JobHireStatus.HIRING &&
      Date.now() - Number(dayjs(record.lastSeenDate)) > 6 * 60 * 60 * 1000)
  ) {
    const positionNameElHandle = await pageMapByName.boss!.$(
      `#main .chat-conversation [ka="geek_chat_job_detail"] .right-content`
    )
    if (!positionNameElHandle) {
      return false
    }
    positionNameElHandle.click()
    try {
      const targetPage = await waitForPage(
        // waitForPage 要的是 BrowserContext：Playwright 的页面隶属 context，
        // Browser 上既没有 pages() 也没有 'page' 事件。
        // 此处原为 Puppeteer 时代直译过来的 `.browser()` —— 而 Playwright 的 Page
        // 上**根本没有 browser() 方法**，一调就 TypeError。迁移时没被发现，是因为
        // 那会儿 utils/playwright 还是无类型的 .mjs（现已补 .d.mts）。
        pageMapByName.boss!.context(),
        async (page) => {
          const url = page.url()
          if (
            url.startsWith(`https://www.zhipin.com/job_detail/${encryptJobId}`) &&
            (await page.evaluate(
              () =>
                !!document.querySelector('#main .job-banner') ||
                !!document.documentElement.innerText?.includes(`您访问的页面不存在`)
            ))
          ) {
            return true
          }
          return false
        },
        { timeout: 15 * 1000 }
      )
      const htmlContent = await targetPage.content()
      if (htmlContent) {
        const $ = cheerio.load(htmlContent)
        const [jobBannerEl] = $('#main .job-banner') ?? []
        if (!jobBannerEl) {
          console.log(`access might be blocked`)
          if (
            htmlContent.includes(`您访问的页面不存在`) ||
            location.href === `https://www.zhipin.com/`
          ) {
            await saveJobHireStatusRecord(null, {
              encryptJobId,
              hireStatus: JobHireStatus.DELETED,
              lastSeenDate: new Date()
            })
          }
        } else {
          const [jobStatusTextEl] = $('#main .job-banner .job-status') ?? []
          if (jobStatusTextEl) {
            const jobStatusText = $(jobStatusTextEl).text()?.trim() ?? ''
            if ([`职位已关闭`].includes(jobStatusText)) {
              await saveJobHireStatusRecord(null, {
                encryptJobId,
                hireStatus: JobHireStatus.CLOSED,
                lastSeenDate: new Date()
              })
            } else {
              await saveJobHireStatusRecord(null, {
                encryptJobId,
                hireStatus: JobHireStatus.HIRING,
                lastSeenDate: new Date()
              })
            }
          }
        }
      }
      targetPage.close().catch(() => void 0)
    } catch (err) {
      console.log(`checkJobIsClosed error: ${err}`)
    }
    record = await getJobHireStatusRecord(null, encryptJobId)
  }
  if (record.hireStatus !== JobHireStatus.HIRING) {
    isJobClosed = true
  }
  return isJobClosed
}

let browser: Browser | null = null
let context: BrowserContext | null = null

/**
 * 浏览器**启动**失败的退避计数器 —— 模块级单例。
 *
 * 必须是单例：`mainLoop` 每轮都会调用一次，每次新建会让计数每轮归零，
 * 退避就退化成「每次都是 5 秒」。成功启动一次后 `launchWithBackoff` 自己 reset。
 */
const browserLaunchBackoff = createBrowserLaunchBackoff(resolveBrowserLaunchRetryOptions())
const reminderRunSummary = {
  jobs_scanned: 0,
  jobs_matched: 0,
  jobs_mismatched: 0,
  jobs_unknown: 0,
  chat_attempted: 0,
  chat_started: 0,
  chat_failed: 0,
  marked_not_suit: 0
}
const reminderRunId = process.env.GEEKGEEKRUN_RUN_ID || randomUUID()
let reminderSummaryReported = false
function reportReminderRunSummary() {
  if (reminderSummaryReported) return
  reminderSummaryReported = true
  try {
    const llm = getRunCounters()
    getUiAnalyticsClient().track('run_summary', {
      run_id: reminderRunId,
      worker_mode: 'readNoReplyAutoReminderMain',
      ...reminderRunSummary,
      llm_requests: llm.llm_requests,
      llm_cache_hits: llm.llm_cache_hits
    })
  } catch {
    // 埋点失败不影响任务收尾
  }
}
process.once('exit', () => {
  try { reportReminderRunSummary() } catch { /* exit 阶段不再抛错 */ }
})
const sendReminderMessage = async (targetPage: Page, content: string) => {
  reminderRunSummary.chat_attempted += 1
  try {
    const result = await sendMessage(targetPage, content)
    reminderRunSummary.chat_started += 1
    return result
  } catch (err) {
    reminderRunSummary.chat_failed += 1
    throw err
  }
}



/** Playwright 不暴露 browser.process()，关闭靠 browser.close()——context 会一并关闭。 */
async function closeBrowserPair() {
  try { await context?.close() } catch { /* 已关闭 */ }
  try { await browser?.close() } catch { /* 已关闭 */ }
  browser = null
  context = null
}

const mainLoop = async (executablePath: string) => {
  // Playwright 不暴露进程句柄；用上一轮的 closeBrowserPair 已收干净，
  // 这里兜底清空引用，避免残留 browser/context 指针误操作
  if (browser || context) {
    await closeBrowserPair()
  }
  let bossCookies = readStorageFile('boss-cookies.json')
  let cookieCheckResult = checkCookieListFormat(bossCookies)
  while (!cookieCheckResult) {
    try {
      await closeBrowserPair()
    } catch (err) {
      console.log(`close browser failed`, err)
    }
    try {
      const { exitCode } = await requestCookieAssistant()
      if (exitCode === 1) {
        throw new Error('USER_CANCELLED_LOGIN')
      }
      bossCookies = readStorageFile('boss-cookies.json')
      cookieCheckResult = checkCookieListFormat(bossCookies)
    } catch (err) {
      try {
        await requestMessageBox({
          type: 'error',
          message: '登录状态无效',
          detail: '请重新登录BOSS直聘'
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
            id: 'basic-cookie-check',
            status: 'rejected'
          },
          runRecordId
        }
      })
      throw new Error('LOGIN_STATUS_INVALID')
    }
  }
  sendToDaemon({
    type: 'worker-to-gui-message',
    workerId: process.env.GEEKGEEKRUND_WORKER_ID,
    data: {
      type: 'prerequisite-step-by-step-check',
      step: {
        id: 'basic-cookie-check',
        status: 'fulfilled'
      },
      runRecordId
    }
  })
  const canNotConfirmIfHasReadMsgTemplateList = [
    'Boss还没查看你的消息',
    '你与该职位竞争者PK情况',
    '简历诊断提醒',
    '附件简历还没准备好',
    '设置合适的期望薪资范围'
  ].map((it) => new RegExp(it))
  // 浏览器启动这一层有退避（与开聊 worker 共用同一套策略）：
  // 一次尝试 = 启动 + 打开初始化测试页；起不来时 5s → 10s 重试，3 次仍失败就抛 BrowserLaunchFailedError，
  // 由外层 catch 上报 BROWSER_LAUNCH_FAILED 后退出。
  ;({ browser, context } = (await launchWithBackoff({
    backoff: browserLaunchBackoff,
    sleep,
    onExhausted: confirmBrowserLaunchRetry,
    // 启动 + 初始化测试页是一个整体（15 秒总时限）：任一环节失败都抛出去交给退避。
    launch: () =>
      launchBrowserWithInitTest({
        start: () => bootstrap(executablePath),
        openPage: (pair) => pair.context.newPage(),
        close: async (pair) => {
          await pair.context.close().catch(() => void 0)
          await pair.browser.close().catch(() => void 0)
        }
      }),
    onRetry: ({ attempt, maxAttempts, delayMs, error }) => {
      console.error(
        `[browser-init] 第 ${attempt}/${maxAttempts} 次初始化失败（启动或测试页访问），${delayMs}ms 后重试：${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  })) as Awaited<ReturnType<typeof bootstrap>>)
  // 测试页通过 = 首次初始化完成：此后浏览器再起不来不退避、不征询。
  markBrowserLaunchInitialized()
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
  await launchBoss(context!)

  await sleep(1000)
  pageMapByName.boss!.bringToFront()
  await sleep(2000)

  const currentPageUrl = pageMapByName.boss!.url() ?? ''
  // #region
  if (currentPageUrl.startsWith('https://www.zhipin.com/web/user/')) {
    writeStorageFile('boss-cookies.json', [])
    try {
      await closeBrowserPair()
    } catch (err) {
      console.log(`close browser failed`, err)
    }
    try {
      const { exitCode } = await requestCookieAssistant()
      if (exitCode === 1) {
        throw new Error('USER_CANCELLED_LOGIN')
      }
    } catch (err) {
      try {
        await requestMessageBox({
          type: 'error',
          message: '登录状态无效',
          detail: '请重新登录BOSS直聘'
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
            id: 'login-status-check',
            status: 'rejected'
          },
          runRecordId
        }
      })
      throw new Error('LOGIN_STATUS_INVALID')
    }
    throw new Error('THROW_FOR_RETRY')
  }
  if (
    currentPageUrl.startsWith('https://www.zhipin.com/web/common/403.html') ||
    currentPageUrl.startsWith('https://www.zhipin.com/web/common/error.html')
  ) {
    sendToDaemon({
      type: 'worker-to-gui-message',
      workerId: process.env.GEEKGEEKRUND_WORKER_ID,
      data: {
        type: 'prerequisite-step-by-step-check',
        step: {
          id: 'login-status-check',
          status: 'rejected'
        },
        runRecordId
      }
    })
    throw new Error('ACCESS_IS_DENIED')
  }
  if (currentPageUrl.startsWith('https://www.zhipin.com/web/user/safe/verify-slider')) {
    const validateRes: any = await pageMapByName
      .boss!.waitForResponse(
        (response) => {
          if (
            response.url().startsWith('https://www.zhipin.com/wapi/zpAntispam/v2/geetest/validate')
          ) {
            return true
          }
          return false
        },
        {
          timeout: 0
        }
      )
      .then((res) => {
        return res.json()
      })
    if (validateRes.code === 0) {
      await storeStorage(context!)
      sendToDaemon({
        type: 'worker-to-gui-message',
        workerId: process.env.GEEKGEEKRUND_WORKER_ID,
        data: {
          type: 'prerequisite-step-by-step-check',
          step: {
            id: 'login-status-check',
            status: 'rejected'
          },
          runRecordId
        }
      })
      throw new Error('CAPTCHA_PASSED_AND_NEED_RESTART')
    }
  }
  sendToDaemon({
    type: 'worker-to-gui-message',
    workerId: process.env.GEEKGEEKRUND_WORKER_ID,
    data: {
      type: 'prerequisite-step-by-step-check',
      step: {
        id: 'login-status-check',
        status: 'fulfilled'
      },
      runRecordId
    }
  })
  // #endregion
  // check set security question tip modal
  let setSecurityQuestionTipModelProxy = await pageMapByName.boss!.$(
    '.dialog-wrap.dialog-account-safe'
  )
  if (setSecurityQuestionTipModelProxy) {
    await sleep(1000)
    setSecurityQuestionTipModelProxy = await pageMapByName.boss!.$(
      '.dialog-wrap.dialog-account-safe'
    )
    const closeButtonProxy = await setSecurityQuestionTipModelProxy?.$('.close')

    if (setSecurityQuestionTipModelProxy && closeButtonProxy) {
      await closeButtonProxy.click()
    }
  }

  let cursorToContinueFind = 0

  // eslint-disable-next-line no-constant-condition
  while (true) {
    await pageMapByName.boss?.waitForFunction(() => {
      return Array.isArray(
        (document.querySelector('.main-wrap .chat-user') as any)?.__vue__?.list
      )
    })
    // find target boss - with unread icon, or recommend system message
    const friendListData = (await pageMapByName.boss!.evaluate(
      readChatListFromPage
    )) as ReminderChatListItem[]
    const toCheckItemAtIndex = friendListData.findIndex((it, index) => {
      return (
        index >= cursorToContinueFind &&
        (onlyRemindBossWithoutBlockCompanyName && blockCompanyNameRegExp
          ? !blockCompanyNameRegExp.test(it.brandName)
          : true) &&
        (rechatLimitDay && it.updateTime
          ? +new Date() - it.updateTime < rechatLimitDay * 24 * 60 * 60 * 1000
          : true) &&
        ((((it.lastIsSelf &&
          it.lastMsgStatus === MsgStatus.HAS_READ &&
          !it.lastText.includes('你撤回了')) ||
          canNotConfirmIfHasReadMsgTemplateList.some((regExp) => regExp.test(it.lastText))) &&
          !it.unreadCount) ||
          (!it.lastIsSelf && it.lastText === '开场问题，期待你的回答'))
      )
    })

    if (toCheckItemAtIndex < 0) {
      const isFinished = await pageMapByName.boss!.evaluate(
        `(document.querySelector(
          '.main-wrap .chat-user .user-list-content div[role=tfoot] .finished'
          )?.textContent ?? '').includes('没有')`
      )
      if (isFinished) {
        // list has all loaded and no more target job
        // go back to first job
        cursorToContinueFind = 0
        await pageMapByName.boss?.evaluate(() => {
          ;(() => {
            ;(document.querySelector(
              '.chat-content .user-list .user-list-content'
            ) as any)?.__vue__?.scrollToIndex(0)
          })()
        })
        await sleep(10000)
      } else {
        cursorToContinueFind = friendListData.length - 1
        await pageMapByName.boss?.evaluate(() => {
          ;(() => {
            ;(document.querySelector(
              '.chat-content .user-list .user-list-content'
            ) as any)?.__vue__?.scrollToBottom()
          })()
        })
        await sleep(3000)
      }
      continue
    } else {
      cursorToContinueFind = toCheckItemAtIndex
      await pageMapByName.boss?.evaluate((toCheckItemAtIndex) => {
        ;(() => {
          ;(document.querySelector(
            '.chat-content .user-list .user-list-content'
          ) as any)?.__vue__?.scrollToIndex(toCheckItemAtIndex)
        })()
      }, toCheckItemAtIndex)
      await sleep(3000)

      const targetElProxy = await (async () => {
        const jsHandle = (
          await pageMapByName.boss?.evaluateHandle((encryptJobId) => {
            const jobLiEls = document.querySelectorAll(
              '.main-wrap .chat-user .user-list-content ul[role=group] li[role=listitem]'
            )
            return [...jobLiEls].find((it) => {
              return (it as any).__vue__.source.encryptJobId === encryptJobId
            })
          }, friendListData[toCheckItemAtIndex].encryptJobId)
        )?.asElement()
        return jsHandle
      })()
      await targetElProxy?.click()
      await pageMapByName.boss!.waitForResponse((response) => {
        if (response.url().startsWith('https://www.zhipin.com/wapi/zpchat/geek/historyMsg')) {
          return true
        }
        return false
      })
    }
    await sleepWithRandomDelay(1500)
    // check if expect job type match
    let isExpectJobTypeMatch = true
    if (onlyRemindBossWithExpectJobType) {
      const selectedFriendInfo = await pageMapByName.boss?.evaluate(
        readSelectedFriendFromPage
      )
      if (!selectedFriendInfo) {
        isExpectJobTypeMatch = false
      } else {
        const jobType = selectedFriendInfo?.positionName
        if (!jobType) {
          isExpectJobTypeMatch = false
        } else {
          const regExp = new RegExp(expectJobTypeRegExpStr)
          isExpectJobTypeMatch = regExp.test(jobType)
        }
      }
    }
    const conversationInfo = await pageMapByName.boss?.evaluate(readConversationFromPage)

    const historyMessageList =
      (await pageMapByName.boss?.evaluate(readHistoryMessagesFromPage))?.filter(
        messageForSaveFilter
      ) ?? []

    const lastGeekMessageSendTime = historyMessageList.findLast((it) => it.isSelf)?.time ?? 0
    const isJobClosed = await checkJobIsClosed()
    if (
      !isJobClosed &&
      isExpectJobTypeMatch &&
      historyMessageList[historyMessageList.length - 1].isSelf &&
      historyMessageList[historyMessageList.length - 1].status === MsgStatus.HAS_READ &&
      ((conversationInfo &&
        Object.hasOwn(conversationInfo, 'bothTalked') &&
        !conversationInfo.bothTalked) ||
        !historyMessageList.filter(
          (it) => !it.isSelf // not sent by me
        ).length) &&
      // don't disturb too much
      Date.now() - lastGeekMessageSendTime >=
        (throttleIntervalMinutes + 4 * Math.random()) * 60 * 1000
    ) {
      await sleepWithRandomDelay(3250)
      const messageList = historyMessageList
        .filter((it) => it.bizType !== 101 && it.isSelf)
        .slice(-recentMessageQuantityForLlm)
      if (!messageList?.length) {
        if (openContentSource === OPEN_CONTENT_SOURCE.CONSTANT_CONTENT) {
          await sendReminderMessage(pageMapByName.boss!, constantOpenContent)
          gtag('rnrr_llm_content_sent')
        } else {
          try {
            const textToSend = await getGptContent(messageList)
            await sendReminderMessage(pageMapByName.boss!, textToSend)
            gtag('rnrr_llm_content_sent')
          } catch (err) {
            console.log(err)
            await sendReminderMessage(pageMapByName.boss!, constantOpenContent)
            gtag('rnrr_look_forward_reply_emotion_sent', {
              fallback: true
            })
          }
        }
      } else {
        if (rechatContentSource === RECHAT_CONTENT_SOURCE.GEMINI_WITH_CHAT_CONTEXT) {
          try {
            const textToSend = await getGptContent(messageList)
            await sendReminderMessage(pageMapByName.boss!, textToSend)
            gtag('rnrr_llm_content_sent')
          } catch (err) {
            console.log(err)
            if (rechatLlmFallback === RECHAT_LLM_FALLBACK.SEND_LOOK_FORWARD_EMOTION) {
              await sendLookForwardReplyEmotion(pageMapByName.boss!)
              gtag('rnrr_look_forward_reply_emotion_sent', {
                fallback: true
              })
            } else {
              gtag('rnrr_encounter_error', {
                error: err
              })
              throw err
            }
          }
        } else {
          await sendLookForwardReplyEmotion(pageMapByName.boss!)
          gtag('rnrr_look_forward_reply_emotion_sent')
        }
      }
    } else {
      cursorToContinueFind += 1
    }
    await sleep(1000)
    await saveCurrentChatRecord(pageMapByName.boss!)
    await sleep(3000)
  }
}

const rerunInterval = (() => {
  let v = Number(process.env.MAIN_BOSSGEEKGO_RERUN_INTERVAL)
  if (isNaN(v)) {
    v = 5000
  }

  return v
})()

const runRecordId = minimist(process.argv.slice(2))['run-record-id'] ?? null
export async function runEntry() {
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
    await exitWithReason('DAEMON_HANDSHAKE_FAILED', {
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
  let puppeteerExecutable = await resolveChromiumBrowser()
  if (!puppeteerExecutable) {
    try {
      await requestBrowserAssistant({ autoFind: true })
    } catch (error) {
      //
    }
    puppeteerExecutable = await resolveChromiumBrowser()
  }
  if (!puppeteerExecutable) {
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
    throw new Error(`BROWSER_NOT_FOUND`)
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
  const executablePath = puppeteerExecutable.executablePath
  while (true) {
    try {
      await mainLoop(executablePath)
    } catch (err) {
      console.error(err)
      try {
        await pageMapByName['boss']?.close()
      } catch {
        //
      }
      const shouldExit = await checkShouldExit()
      if (shouldExit) {
        process.exit(0)
        return
      }
      // handle error
      if (err instanceof Error) {
        // 浏览器启动退避已用尽——上报终态原因退出，不再落回外层「睡 5 秒重来」。
        // 两种收场：问不到用户（BROWSER_LAUNCH_FAILED）/ 用户选了中止（USER_REFUSED_CONTINUE）。
        const launchExitCode = (err as Error & { code?: string }).code
        if (launchExitCode === 'BROWSER_LAUNCH_FAILED' || launchExitCode === 'USER_REFUSED_CONTINUE') {
          const detail = (err as Error & { detail?: Record<string, unknown> }).detail
          await exitWithReason(launchExitCode, { detail })
          break
        }
        if (err.message.includes('LOGIN_STATUS_INVALID')) {
          await exitWithReason('LOGIN_STATUS_INVALID')
          break
        }
        if (err.message.includes('ERR_INTERNET_DISCONNECTED')) {
          await exitWithReason('ERR_INTERNET_DISCONNECTED')
          break
        }
        if (err.message.includes('ACCESS_IS_DENIED')) {
          await exitWithReason('ACCESS_IS_DENIED')
          break
        }
        if (
          err.message.includes(`BROWSER_NOT_FOUND`) ||
          err.message.includes(`Could not find Chrome`) ||
          err.message.includes(`no executable was found`)
        ) {
          await exitWithReason('BROWSER_NOT_FOUND')
          break
        }
        if (err.message === 'CANNOT_FIND_A_USABLE_MODEL') {
          gtag('cannot_find_a_usable_model')
          try {
            await requestMessageBox({
              type: 'error',
              message:
                '未找到可以使用的模型，请确定您所配置的模型均可使用。重启本程序或许可以解决这个问题',
              buttons: ['退出']
            })
          } catch {
            // daemon 不可用时跳过弹窗
          }
          await exitWithReason('LLM_UNAVAILABLE')
          break
        }
      }
    } finally {
      pageMapByName['boss'] = null
      await sleep(rerunInterval)
    }
  }

  process.exit(0)
}

process.once('uncaughtException', (error) => {
  console.error('uncaughtException', error)
  process.exit(1)
})
process.once('unhandledRejection', (error) => {
  console.log('unhandledRejection', error)
  process.exit(1)
})

process.once('disconnect', () => {
  process.exit(0)
})

async function storeStorage(ctx: BrowserContext) {
  // Playwright 的 cookies 是 context 级；localStorage 仍从第一个 page 拿
  const firstPage = ctx.pages()[0]
  const [cookies, localStorage] = await Promise.all([
    ctx.cookies().then(toAppCookieList),
    firstPage
      ?.evaluate(() => {
        return JSON.stringify(window.localStorage)
      })
      .then((res) => (res ? JSON.parse(res) : {}))
  ])
  return Promise.all([
    writeStorageFile('boss-cookies.json', cookies),
    writeStorageFile('boss-local-storage.json', localStorage)
  ])
}
