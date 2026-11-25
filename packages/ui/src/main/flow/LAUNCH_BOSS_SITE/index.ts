import { requestMessageBox, requestBrowserAssistant } from '../../features/ui-request-client.js'
import {
  readStorageFile,
  writeStorageFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import {
  RECOMMEND_JOB_ENTRY_SELECTOR,
  USER_SET_EXPECT_JOB_ENTRIES_SELECTOR
} from '@geekgeekrun/geek-auto-start-chat-with-boss/constant.mjs'
import { setDomainLocalStorage } from '@geekgeekrun/utils/playwright/local-storage.mjs'
import { launchBrowserWithInitTest } from '@geekgeekrun/utils/browser-init-test.mjs'
import { toPlaywrightCookieList } from '@geekgeekrun/utils/playwright/cookie.mjs'
import {
  saveJobInfoFromRecommendPage,
  saveChatStartupRecord,
  saveMarkAsNotSuitRecord,
  saveChatMessageRecord,
  saveJobHireStatusRecord
} from '@geekgeekrun/sqlite-plugin/dist/handlers'
import {
  MarkAsNotSuitReason,
  JobSource,
  JobHireStatus
} from '@geekgeekrun/sqlite-plugin/dist/enums'
import cheerio from 'cheerio'

import fs from 'node:fs'
import type { Page } from 'playwright'
import { pipeWriteRegardlessError } from '../utils/pipe'
import * as JSONStream from 'JSONStream'
import { ChatStartupFrom } from '@geekgeekrun/sqlite-plugin/dist/entity/ChatStartupLog'
import gtag from '../../utils/gtag'
import attachListenerForKillSelfOnParentExited from '../../utils/attachListenerForKillSelfOnParentExited'
import { type ChatMessageRecord } from '@geekgeekrun/sqlite-plugin/src/entity/ChatMessageRecord'
import { BossInfo } from '@geekgeekrun/sqlite-plugin/dist/entity/BossInfo'
import { messageForSaveFilter } from '../../../common/utils/chat-list'

import {
  ensureEditThisCookie,
  editThisCookieExtensionPath
} from '@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension/utils.mjs'
import { initBrowser } from '@geekgeekrun/utils/playwright/init-browser.mjs'
import { resolvePlaywrightBrowser } from '../DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'

/** 本任务派生的浏览器的关闭器；浏览器起来之后才有值。 */
let ownBrowserCloser: (() => Promise<void>) | null = null
async function closeOwnBrowser() {
  await ownBrowserCloser?.()
}

const attachRequestsListener = async (page: Page) => {
  // FIXME: might not work
  async function handleJobDetailPage({ encryptJobId } = { encryptJobId: null }) {
    if (!encryptJobId) {
      return
    }
    try {
      // 注意签名差异：puppeteer 是 (fn, options, ...args)，Playwright 是 (fn, arg, options)
      await page.waitForFunction(
        ({ encryptJobId }) => {
          return (
            location.href.startsWith(`https://www.zhipin.com/job_detail/${encryptJobId}`) &&
            (!!document.querySelector('#main .job-banner') ||
              !!document.documentElement.innerText?.includes(`您访问的页面不存在`))
          )
        },
        { encryptJobId }
      )
      const htmlContent = await page.content()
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
    } catch {
      //
    }
  }

  if (page.url().match(/^https:\/\/www.zhipin.com\/job_detail\/(.+)\.html/)) {
    const encryptJobId = page.url().match(/^https:\/\/www.zhipin.com\/job_detail\/(.+)\.html/)?.[1]
    if (encryptJobId) {
      handleJobDetailPage({ encryptJobId })
    }
  }

  async function getCurrentJobSource() {
    const methodMap = {
      async recommend() {
        return await page.evaluate(
          ({ RECOMMEND_JOB_ENTRY_SELECTOR }) => {
            return document.querySelector(RECOMMEND_JOB_ENTRY_SELECTOR).classList.contains('active')
          },
          {
            RECOMMEND_JOB_ENTRY_SELECTOR
          }
        )
      },
      async expect() {
        return await page.evaluate(
          ({ USER_SET_EXPECT_JOB_ENTRIES_SELECTOR }) => {
            return [...document.querySelectorAll(USER_SET_EXPECT_JOB_ENTRIES_SELECTOR)].some((el) =>
              el.classList.contains('active')
            )
          },
          {
            USER_SET_EXPECT_JOB_ENTRIES_SELECTOR
          }
        )
      },
      async search() {
        const elHandle = await page.$(`.page-jobs-main`)
        const currentKeyWord = await elHandle?.evaluate((el) => {
          return el?.__vue__?.formData?.query
        })
        return !!currentKeyWord
      }
    }
    for (const [type, func] of Object.entries(methodMap)) {
      try {
        if (await func()) {
          return type
        }
      } catch (err) {
        console.error('encounter error when get job source')
      }
    }
    return null
  }

  page.on('response', async (response) => {
    if (response.url().match(/^https:\/\/www.zhipin.com\/job_detail\/(.+)\.html/)) {
      const encryptJobId = response
        .url()
        .match(/^https:\/\/www.zhipin.com\/job_detail\/(.+)\.html/)?.[1]
      if (encryptJobId) {
        handleJobDetailPage({ encryptJobId })
      }
    } else if (response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/job/detail.json')) {
      const data = await response.json()

      console.log(data)
      if (data.code === 0) {
        await saveJobInfoFromRecommendPage(null, data.zpData)
        await saveJobHireStatusRecord(null, {
          encryptJobId: data.zpData.jobInfo.encryptId,
          hireStatus: JobHireStatus.HIRING,
          lastSeenDate: new Date()
        })
      }
    } else if (
      response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/negativefeedback/reasons.json')
    ) {
      const rawReasonResData = (await response.json())?.zpData?.result ?? []
      const reasonCodeToTextMap = await readStorageFile(
        'job-not-suit-reason-code-to-text-cache.json'
      )
      for (const it of rawReasonResData) {
        reasonCodeToTextMap[it.code] = it.text?.content ?? ''
      }
      await writeStorageFile('job-not-suit-reason-code-to-text-cache.json', reasonCodeToTextMap)
    } else if (
      page.url().startsWith('https://www.zhipin.com/web/geek/jobs') &&
      response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/negativefeedback/save.json')
    ) {
      const currentJobData = await page.evaluate(
        'document.querySelector(".job-detail-box").__vue__.data'
      )
      const requestBody = new URLSearchParams(response.request().postData())

      const securityIdInRequest = requestBody.get('securityId')
      const currentJobSecurityId = currentJobData?.securityId

      if (securityIdInRequest !== currentJobSecurityId) {
        return
      }

      const chosenCode = Number(requestBody.get('code'))
      const currentUserInfo = await page.evaluate(
        'document.querySelector(".job-detail-box").__vue__.$store.state.userInfo'
      )
      const reasonCodeToTextMap = await readStorageFile(
        'job-not-suit-reason-code-to-text-cache.json'
      )
      const jobSource = await getCurrentJobSource()
      const markDetail = {
        markFrom: ChatStartupFrom.ManuallyFromRecommendList,
        extInfo: {
          chosenReasonInUi: {
            code: chosenCode,
            text: reasonCodeToTextMap[chosenCode]
          }
        },
        markReason: MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON,
        jobSource: JobSource[jobSource]
      }
      gtag('job_marked_as_not_suit', {
        markFrom: markDetail.markFrom,
        bossActiveTimeDesc: currentJobData?.bossInfo?.activeTimeDesc,
        encryptJobId: currentJobData?.jobInfo?.encryptId,
        jobSource: JobSource[jobSource]
      })
      if (reasonCodeToTextMap[chosenCode]?.includes('活跃度低')) {
        markDetail.markReason = MarkAsNotSuitReason.BOSS_INACTIVE
        markDetail.extInfo.bossActiveTimeDesc = currentJobData?.bossInfo.activeTimeDesc
      }
      await saveMarkAsNotSuitRecord(
        null,
        currentJobData,
        {
          encryptUserId: currentUserInfo.encryptUserId
        },
        markDetail
      )
    } else if (
      page.url().startsWith('https://www.zhipin.com/web/geek/jobs') &&
      response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/friend/add.json')
    ) {
      const request = response.request().url()

      const url = new URL(request)
      const jobIdInAddFriendUrl = url.searchParams.get('jobId')

      // access current page, predict if jobId of current page is equal to jobId in request
      // in case of page changed after startup chat
      const currentJobData = await page.evaluate(
        'document.querySelector(".job-detail-box").__vue__.data'
      )
      const currentJobId = currentJobData?.jobInfo?.encryptId
      if (jobIdInAddFriendUrl !== currentJobId) {
        return
      }

      const currentUserInfo = await page.evaluate(
        'document.querySelector(".job-detail-box").__vue__.$store.state.userInfo'
      )
      const jobSource = await getCurrentJobSource()
      gtag('new_chat_startup', {
        chatStartupFrom: ChatStartupFrom.ManuallyFromRecommendList,
        encryptJobId: currentJobData?.jobInfo?.encryptId,
        jobSource: JobSource[jobSource]
      })
      await saveChatStartupRecord(
        null,
        currentJobData,
        {
          encryptUserId: currentUserInfo.encryptUserId
        },
        {
          chatStartupFrom: ChatStartupFrom.ManuallyFromRecommendList,
          jobSource: JobSource[jobSource]
        }
      )
    } else if (
      page.url().startsWith('https://www.zhipin.com/web/geek/chat') &&
      response.url().startsWith('https://www.zhipin.com/wapi/zpchat/geek/historyMsg')
    ) {
      const currentUserInfo = await page.evaluate(
        'document.querySelector(".main-wrap").__vue__.$store.state.userInfo'
      )
      const request = response.request().url()

      const url = new URL(request)
      const encryptBossIdInAddFriendUrl = url.searchParams.get('bossId')

      const bossInfo =
        (await page.evaluate(
          'document.querySelector(".chat-conversation .chat-record")?.__vue__?.boss'
        )) ?? null
      if (!bossInfo) {
        console.warn('cannot find boss info on page.')
        return
      }
      const ds = null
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
      if (encryptBossIdInAddFriendUrl !== bossInfo.encryptBossId) {
        return
      }
      const rawChatRecordList =
        (
          await page.evaluate(
            'document.querySelector(".message-content .chat-record").__vue__.list$'
          )
        )?.filter(messageForSaveFilter) ?? []

      const chatRecordList = rawChatRecordList.map((it) => {
        const mappedItem = {} as InstanceType<typeof ChatMessageRecord>
        mappedItem.mid = it.mid
        mappedItem.encryptFromUserId = it.isSelf
          ? currentUserInfo.encryptUserId
          : bossInfo.encryptBossId
        mappedItem.encryptToUserId = it.isSelf
          ? bossInfo.encryptBossId
          : currentUserInfo.encryptUserId
        mappedItem.style = it.isSelf ? 'sent' : 'received'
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
  })

  // 结果未被使用；本函数是 fire-and-forget 调用的，超时/页面关闭都会 reject，
  // 故显式吞掉——否则变成未处理的 Promise 拒绝（迁移前同样存在此隐患）。
  await page
    .waitForResponse((response) => {
      if (response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/job/detail.json')) {
        return true
      }
      return false
    })
    .catch(() => {})
}

export async function launchBossSite() {
  await ensureEditThisCookie()

  // 浏览器供给：按用户选择的 Playwright 引擎解析启动规格。
  // Playwright 不读 PUPPETEER_EXECUTABLE_PATH；记录/偏好由解析器统一读取。
  // 常规情况下父进程 spawn 前已解析并落盘记录，此处的助手兜底只在记录中途失效时才会走到。
  let resolution = await resolvePlaywrightBrowser()
  if (!resolution.browser && !resolution.needsDownload) {
    try {
      await requestBrowserAssistant({ autoFind: true })
    } catch (error) {
      // daemon 不可用或 spawn 失败——放弃，让后续 messageBox 提示用户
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

  const bossCookies = readStorageFile('boss-cookies.json')
  const bossLocalStorage = readStorageFile('boss-local-storage.json')

  // Playwright 基座（stealth + laodeng 由基座统一装配）。EditThisCookie 经基座的
  // CDP Extensions.loadUnpacked 预加载——品牌版 Chrome 137+ 已禁用 --load-extension。
  // 每个需要自己开浏览器的脚本，在正式开始干活之前都先过「启动 + 初始化测试页」这一步
  // （15 秒总时限；见 @geekgeekrun/utils/browser-init-test.mjs）。
  //
  // **手动逛是一次性动作**：由主进程在用户点击时直接 spawn，不归守护进程管，因此
  // 这里**没有重试退避、也不会被自动重启**——失败就提示并退出，让用户再点一次即可。
  // 与两个 worker（重试单位 = 启动 + 测试页，3 次后征询）刻意不同。
  // 先取出路径再进闭包：`browserExecutable` 是 let，narrowing 不会跨回调保留
  const browserExecutablePath = browserExecutable.executablePath
  let browserPair: { browser: any; context: any }
  try {
    browserPair = await launchBrowserWithInitTest({
      start: () =>
        initBrowser({
          browserType: resolution.engine,
          executablePath: browserExecutablePath,
          enableExtensions: [editThisCookieExtensionPath]
        }),
      openPage: (pair: { context: any }) => pair.context.newPage(),
      close: async (pair: { browser: any; context: any }) => {
        await pair.context.close().catch(() => void 0)
        if (pair.browser) {
          await pair.browser.close().catch(() => void 0)
        }
      }
    })
  } catch (err) {
    console.error('浏览器初始化失败', err)
    try {
      await requestMessageBox({
        type: 'error',
        message: '浏览器初始化失败',
        detail: '浏览器未能通过初始化测试页检查，请确认浏览器配置后重试。'
      })
    } catch {
      // daemon 不可用时跳过弹窗
    }
    process.exit(1)
    return
  }
  const { browser, context } = browserPair
  // 供失联收尾使用：守护进程被强杀时没人来做进程组清理，任务得自己关掉浏览器
  ownBrowserCloser = async () => {
    try {
      await (browser ?? context).close()
    } catch {
      // 已关闭
    }
  }

  // cookie 注入改为 context 级批量注入。转换必不可少：addCookies 只认 Strict/Lax/None，
  // 且一条不合法就整批抛错（旧逻辑写入的 'unspecified' 会直接失败）——详见 toPlaywrightCookieList。
  await context.addCookies(toPlaywrightCookieList(bossCookies))

  const localStoragePageUrl = `https://www.zhipin.com/desktop/`
  await setDomainLocalStorage(context, localStoragePageUrl, bossLocalStorage)

  //#region pipe
  let pipeForWrite: null | fs.WriteStream = null
  let pipeForRead: null | fs.ReadStream = null
  try {
    pipeForWrite = fs.createWriteStream(null, { fd: 3 })
  } catch {
    console.warn('pipeForWrite is not available')
  }
  try {
    pipeForRead = fs.createReadStream(null, { fd: 3 })
  } catch {
    console.warn('pipeForRead is not available')
  }
  pipeForRead?.pipe(JSONStream.parse())?.on('data', async function handler(data) {
    if (data.type !== 'NEW_WINDOW') {
      return
    }
    const page = await context.newPage()
    await page.goto(data.url)
  })

  pipeWriteRegardlessError(
    pipeForWrite,
    JSON.stringify({
      type: 'SUB_PROCESS_OF_OPEN_BOSS_SITE_READY'
    })
  )
  //#endregion
  gtag('launch_boss_site_ready')

  // 关掉最后一个页面即收尾。Playwright 无 target 概念、也不暴露浏览器子进程句柄
  // （Puppeteer 侧是 targetdestroyed + browser.process().kill()），故改为按页面计数 + 关闭上下文。
  // 实测：page 的 'close' 事件触发时该页已从 context.pages() 移除，故此处判 0 与 Puppeteer 语义一致。
  const handleLastPageClosed = async () => {
    if (context.pages().length) {
      return
    }
    try {
      await (browser ?? context).close()
    } catch {
      // 已关闭
    }
    pipeWriteRegardlessError(
      pipeForWrite,
      JSON.stringify({
        type: 'SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED'
      })
    )
    process.exit(0)
  }
  const attachPageListeners = (page: Page) => {
    attachRequestsListener(page)
    page.once('close', () => {
      void handleLastPageClosed()
    })
  }
  // 未来打开的页面 + 启动时已存在的页面（持久化上下文自带一个 about:blank）。
  // 迁移前是「另开一页、关掉初始页」，两者最终都是一个已挂监听的空白页，故不再做那次腾挪。
  context.on('page', attachPageListeners)
  context.pages().forEach(attachPageListeners)
}

attachListenerForKillSelfOnParentExited({
  // 失联自杀前先关掉本任务派生的浏览器 —— 守护进程被强杀时没人来做进程组清理，
  // 只能任务自己收尾，否则留下的是一个谁都不认领的 Chromium。
  onBeforeExit: async () => {
    await closeOwnBrowser()
  }
})
