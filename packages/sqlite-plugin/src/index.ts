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
  saveAiMatchRecord,
  saveChatStartupRecord,
  saveJobInfoFromRecommendPage,
  saveMarkAsNotSuitRecord,
  saveJobHireStatusRecord,
  saveUserInfo,
  getNotSuitMarkRecordsInLastSomeDays,
  getChatStartupRecordsInLastSomeDays,
  getBossIdsByJobIds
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
        await saveUserInfo(null, userInfo)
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
        // 跨轮次记忆回灌（规范 data-persistence「持久层作为跨轮次记忆回灌屏蔽集合」）。
        //
        // P9 端点化时这里被改成了 stub（只打一句 warn 就 return），注释写着
        // 「正确做法是让 daemon 暴露 GET 端点」——那些端点后来确实落地了
        // （/api/records/not-suit/recent、/chat-startup/recent、/boss-ids），
        // 但这段没有跟着恢复。后果是**跨轮次去重整个失效**：每一轮都从空集合开始，
        // 于是对 30 天内已经聊过的 boss 重复开聊、对已标记不合适的岗位重复处理。
        if (
          jobNotMatchStrategy !== MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL &&
          jobNotActiveStrategy !== MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL &&
          expectCityNotMatchStrategy !== MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
        ) {
          return
        }

        const last7DayMarkRecords = (await getNotSuitMarkRecordsInLastSomeDays(null, 7)) ?? []

        /** 按策略把命中的 markReason 对应的岗位 id 灌进 blockJobNotSuit */
        const seedByReasons = (strategy: unknown, reasons: unknown[]) => {
          if (
            strategy !== MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL &&
            strategy !== MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
          ) {
            return
          }
          for (const it of last7DayMarkRecords) {
            if (reasons.includes(it.markReason)) {
              blockJobNotSuit.add(it.encryptJobId)
            }
          }
        }

        seedByReasons(jobNotMatchStrategy, [
          MarkAsNotSuitReason.JOB_NOT_SUIT,
          MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON
        ])
        seedByReasons(jobNotActiveStrategy, [MarkAsNotSuitReason.BOSS_INACTIVE])
        seedByReasons(expectCityNotMatchStrategy, [MarkAsNotSuitReason.JOB_CITY_NOT_SUIT])

        const last30DayChatStartupRecords =
          (await getChatStartupRecordsInLastSomeDays(null, 30)) ?? []
        const chattedJobIds = last30DayChatStartupRecords.map((it: any) => it.encryptJobId)
        if (chattedJobIds.length === 0) {
          return
        }
        // 每 200 个岗位 id 一批查其所属 Boss——一次性全塞进 query string 会超长。
        // 原实现用 lodash/chunk；本包已不再依赖 lodash，改用等价的本地分片。
        for (let i = 0; i < chattedJobIds.length; i += 200) {
          const chunkIds = chattedJobIds.slice(i, i + 200)
          const bossIds = ((await getBossIdsByJobIds(null, chunkIds)) ?? []) as any[]
          for (const it of bossIds) {
            blockBossNotNewChat.add(it.encryptBossId)
          }
        }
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
      async (_jobInfo: any, { chatStartupFrom = ChatStartupFrom.AutoFromRecommendList, jobSource = undefined, matchMethod = undefined, aiMatchRecordId = undefined, filterConditions = undefined }: any = {}) => {
        await saveChatStartupRecord(null, _jobInfo, this.userInfo, {
          autoStartupChatRecordId: this.runRecordId,
          chatStartupFrom,
          jobSource,
          matchMethod,
          aiMatchRecordId,
          filterConditions
        })
      }
    )

    hooks.jobMarkedAsNotSuit.tapPromise(
      'SqlitePlugin',
      async (_jobInfo: any, { markFrom = ChatStartupFrom.AutoFromRecommendList, markReason = undefined, extInfo = undefined, markOp = undefined, jobSource = undefined, notSuitReasons = undefined, filterConditions = undefined, matchMethod = undefined, aiMatchRecordId = undefined }: any = {}) => {
        await saveMarkAsNotSuitRecord(null, _jobInfo, this.userInfo, {
          autoStartupChatRecordId: this.runRecordId,
          markFrom,
          markReason,
          extInfo,
          markOp,
          jobSource,
          notSuitReasons,
          filterConditions,
          matchMethod,
          aiMatchRecordId
        })
      }
    )

    // AI 判定落库；worker 通过 matchContext.aiMatchRecordId 拿到 id 再回填到
    // 后续的开聊/标记记录上。
    hooks.jobMatchedWithLlm.tapPromise('SqlitePlugin', async (matchContext: any = {}) => {
      const encryptJobId = matchContext?.encryptJobId
      if (!encryptJobId) return
      matchContext.aiMatchRecordId = await saveAiMatchRecord(null, {
        encryptJobId,
        matchScore: matchContext.matchScore,
        explain: matchContext.explain,
        reason: matchContext.reason,
        thinkingContent: matchContext.thinkingContent
      })
    })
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
export * from './entity/AiMatchRecord.js'
