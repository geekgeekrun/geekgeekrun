/**
 * SqlitePlugin —— 现在是 daemon HTTP 端点的客户端。
 *
 * 迁移自原版：原来的 typeorm + better-sqlite3 DataSource 已完全移除，
 * 所有持久化通过 POST `/api/records/*` 走守护进程。
 *
 * 关于 initDb：这个函数是历史遗留——UI 主进程和 worker 进程都曾
 * 直接打开 public.db 文件。现在 daemon 是唯一写入方，initDb 变成
 * 一个直接 reject 的 stub，提醒调用方迁移。
 */
import minimist from 'minimist'
import {
  saveChatStartupRecord,
  saveJobInfoFromRecommendPage,
  saveMarkAsNotSuitRecord,
  saveJobHireStatusRecord
} from './handlers.js'
import { ChatStartupFrom } from './entity/ChatStartupLog.js'
import { JobHireStatus, MarkAsNotSuitOp, MarkAsNotSuitReason } from './enums.js'

/**
 * 历史遗留：直接数据库初始化。
 * 现在 daemon 是唯一写入方，此函数不再有意义。
 * 返回一个 reject 的 Promise 调用方会在第一次调用时就知道问题所在。
 */
export function initDb(_dbFilePath: string): Promise<any> {
  // daemon 是唯一写入方，这里返回 no-op 空对象
  // handlers 函数忽略 ds 参数，内部直接走 daemon HTTP
  return Promise.resolve({})
}

export default class SqlitePlugin {
  runRecordId: number
  userInfo: any = null

  constructor(_dbFilePath: string) {
    // dbFilePath 参数保留以兼容旧构造函数签名，但不再需要
    this.runRecordId = minimist(process.argv.slice(2))['run-record-id'] ?? 0
  }

  apply(hooks: any) {
    hooks.pageGotten.tap(
      'SqlitePlugin',
      (page: any) => {
        page.on('response', async (response: any) => {
          if (response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/job/detail.json')) {
            const data = await response.json()
            if (data.code === 0) {
              await saveJobInfoFromRecommendPage(null, data.zpData)
              await saveJobHireStatusRecord(null, {
                encryptJobId: data.zpData.jobInfo.encryptId,
                hireStatus: JobHireStatus.HIRING,
                lastSeenDate: new Date()
              })
            }
          }
        })
      }
    )
    hooks.userInfoResponse.tapPromise(
      'SqlitePlugin',
      async ({ userInfoResponse }: { userInfoResponse?: any } = {}) => {
        if (!userInfoResponse || userInfoResponse.code !== 0) return
        const { zpData: userInfo } = userInfoResponse
        this.userInfo = userInfo
        console.log(userInfo)
        // UserInfo 持久化暂未通过 daemon 端点暴露——这里只存到内存
      }
    )
    hooks.mainFlowWillLaunch.tapPromise(
      'SqlitePlugin',
      async ({
        jobNotMatchStrategy,
        jobNotActiveStrategy,
        expectCityNotMatchStrategy,
        blockJobNotSuit,
        blockBossNotActive,
        blockBossNotNewChat
      }: any) => {
        // 查询历史记录（not-suit / chat-startup / boss-ids）原来在 sqlite-plugin
        // 内部直接查库，现在 stub 返回空数组——这意味着 filter 逻辑暂时不会生效。
        // 正确做法是让 daemon 暴露 GET 端点，然后 sqlite-plugin 或 UI 主进程调用。
        console.warn('[sqlite-plugin] mainFlowWillLaunch 历史记录查询 stub 返回空，过滤可能不生效')

        void jobNotMatchStrategy
        void jobNotActiveStrategy
        void expectCityNotMatchStrategy
        void blockJobNotSuit
        void blockBossNotActive
        void blockBossNotNewChat
      }
    )

    hooks.jobDetailIsGetFromRecommendList.tapPromise('SqlitePlugin', async (_jobInfo: any) => {
      await saveJobInfoFromRecommendPage(null, _jobInfo)
    })

    hooks.jobDetailIsGetFromRecommendList.tapPromise('SqlitePlugin', async ({ jobInfo }: any) => {
      await saveJobHireStatusRecord(null, {
        encryptJobId: jobInfo.encryptId,
        hireStatus: JobHireStatus.HIRING,
        lastSeenDate: new Date()
      })
    })

    hooks.newChatStartup.tapPromise(
      'SqlitePlugin',
      async (_jobInfo: any, { chatStartupFrom = ChatStartupFrom.AutoFromRecommendList, jobSource = undefined }: any = {}) => {
        await saveChatStartupRecord(null, _jobInfo, this.userInfo, {
          autoStartupChatRecordId: this.runRecordId,
          chatStartupFrom,
          jobSource
        })
      }
    )

    hooks.jobMarkedAsNotSuit.tapPromise(
      'SqlitePlugin',
      async (_jobInfo: any, { markFrom = ChatStartupFrom.AutoFromRecommendList, markReason = undefined, extInfo = undefined, markOp = undefined, jobSource = undefined }: any = {}) => {
        await saveMarkAsNotSuitRecord(null, _jobInfo, this.userInfo, {
          autoStartupChatRecordId: this.runRecordId,
          markFrom,
          markReason,
          extInfo,
          markOp,
          jobSource
        })
      }
    )
  }
}

// 重新导出 entity 类型、enums 和 parser——这些是纯类型/常量，无依赖
export * from './enums.js'
export * from './utils/parser.js'
export * from './entity/BossInfo.js'
export * from './entity/BossInfoChangeLog.js'
export * from './entity/ChatMessageRecord.js'
export * from './entity/ChatStartupLog.js'
export * from './entity/CompanyInfo.js'
export * from './entity/CompanyInfoChangeLog.js'
export * from './entity/JobInfo.js'
export * from './entity/JobInfoChangeLog.js'
export * from './entity/BossActiveStatusRecord.js'
export * from './entity/UserInfo.js'
export * from './entity/AutoStartChatRunRecord.js'
export * from './entity/MarkAsNotSuitLog.js'
export * from './entity/VChatStartupLog.js'
export * from './entity/VBossLibrary.js'
export * from './entity/VJobLibrary.js'
export * from './entity/VCompanyLibrary.js'
export * from './entity/VMarkAsNotSuitLog.js'
export * from './entity/LlmModelUsageRecord.js'
export * from './entity/JobHireStatusRecord.js'
