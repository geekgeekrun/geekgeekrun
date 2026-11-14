/**
 * sqlite-plugin 的写入/查询函数——现在是 daemon HTTP 端点的包装。
 *
 * 签名保持与旧版兼容：第一个参数 `ds?: any` 接受但忽略
 * （旧代码会传 DataSource 进来），内部一律走 daemon HTTP。
 *
 * 迁移自 @geekgeekrun/sqlite-plugin/src/handlers.ts（typeorm 直写版），
 * daemon 侧持久化逻辑见 packages/daemon/src/data/persistence-write.service.ts。
 */
import { daemonGet, daemonPost } from './daemon-client.js'

// ─── 写入函数 ──────────────────────────────────────────────────────────

/** 保存职位详情（boss + company + job + boss active status） */
export async function saveJobInfoFromRecommendPage(
  _ds: unknown,
  _jobInfo: any
): Promise<void> {
  await daemonPost('/api/records/jobs', { _jobInfo })
}

/** 保存一次启动聊天记录 */
export async function saveChatStartupRecord(
  _ds: unknown,
  _jobInfo: any,
  ctx: { encryptUserId: string },
  opts: {
    autoStartupChatRecordId?: number; chatStartupFrom?: any; jobSource?: any;
    matchMethod?: number; aiMatchRecordId?: number;
    /** 开聊时生效的筛选条件；由服务端规范化 + 按内容 hash 去重 */
    filterConditions?: unknown;
  } = {}
): Promise<void> {
  await daemonPost('/api/records/chat-startup', { _jobInfo, ctx, opts })
}

/** 保存当前登录账号（user_info 表；开聊/标记两个视图的 userName 由它 JOIN 出来） */
export async function saveUserInfo(
  _ds: unknown,
  userInfo: { encryptUserId?: string; name?: string }
): Promise<void> {
  await daemonPost('/api/records/user-info', { userInfo })
}

/** 保存「标记为不合适」记录 */
export async function saveMarkAsNotSuitRecord(
  _ds: unknown,
  _jobInfo: any,
  ctx: { encryptUserId: string },
  opts: {
    autoStartupChatRecordId?: number; markFrom?: any; extInfo?: any;
    markReason?: number | string; markOp?: number | string; jobSource?: any;
    notSuitReasons?: number[];
    filterConditions?: unknown;
    matchMethod?: number; aiMatchRecordId?: number;
  } = {}
): Promise<void> {
  await daemonPost('/api/records/not-suit', { _jobInfo, ctx, opts })
}

/** 保存一条 AI 匹配记录，返回自增 id（用于回填开聊/标记记录的外键列） */
export async function saveAiMatchRecord(
  _ds: unknown,
  record: {
    encryptJobId: string
    matchScore: number
    explain?: string
    reason?: string
    thinkingContent?: string
  }
): Promise<number | undefined> {
  const res = await daemonPost<{ ok: true; id: number }>('/api/records/ai-match', { record })
  return res?.id
}

/** 批量保存聊天消息 */
export async function saveChatMessageRecord(
  _ds: unknown,
  records: any[]
): Promise<void> {
  await daemonPost('/api/records/chat-messages', { records })
}

/** 批量保存 LLM 使用记录 */
export async function saveGptCompletionRequestRecord(
  _ds: unknown,
  records: any[]
): Promise<void> {
  await daemonPost('/api/records/llm-usage', { records })
}

/** 保存招聘状态 */
export async function saveJobHireStatusRecord(
  _ds: unknown,
  record: any
): Promise<void> {
  await daemonPost('/api/records/hire-status', { record })
}

// ─── 查询函数（daemon HTTP GET 端点）───────────────────────────────────
// 调用方需要先启动 daemon 并让 sqlite-plugin 能读到 daemon.lock。

export async function getNotSuitMarkRecordsInLastSomeDays(
  _ds: unknown,
  days = 0
): Promise<any[]> {
  return daemonGet<any[]>(`/api/records/not-suit/recent?days=${days}`)
}

export async function getChatStartupRecordsInLastSomeDays(
  _ds: unknown,
  days = 0
): Promise<any[]> {
  return daemonGet<any[]>(`/api/records/chat-startup/recent?days=${days}`)
}

export async function getBossIdsByJobIds(
  _ds: unknown,
  jobIds: string[] = []
): Promise<any[]> {
  return daemonGet<any[]>(`/api/records/boss-ids?jobIds=${encodeURIComponent(JSON.stringify(jobIds))}`)
}

export async function getJobHireStatusRecord(
  _ds: unknown,
  encryptJobId: string
): Promise<any | null> {
  return daemonGet<any | null>(`/api/records/hire-status/${encodeURIComponent(encryptJobId)}`)
}
