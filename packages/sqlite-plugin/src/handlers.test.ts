import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * sqlite-plugin 的写入/查询包装。
 *
 * 此前**零覆盖**。这一层本身没有业务逻辑——它的全部职责就是「把参数拼成正确的
 * 端点路径与请求体」。而恰恰是这类地方最容易悄悄写错：MCP 那边就出过同类问题
 * （查询名写成 `chat_records`，daemon 认的是 `autoStartChatRecord`，一调就 404）。
 * 所以这里逐个断言**路径与载荷**，把两侧的约定钉住。
 */

const daemonPost = vi.hoisted(() => vi.fn(async () => ({})))
const daemonGet = vi.hoisted(() => vi.fn(async () => []))
vi.mock('./daemon-client.js', () => ({ daemonPost, daemonGet }))

import {
  saveJobInfoFromRecommendPage,
  saveChatStartupRecord,
  saveUserInfo,
  saveMarkAsNotSuitRecord,
  saveChatMessageRecord,
  saveGptCompletionRequestRecord,
  saveJobHireStatusRecord,
  getNotSuitMarkRecordsInLastSomeDays,
  getChatStartupRecordsInLastSomeDays,
  getBossIdsByJobIds,
  getJobHireStatusRecord
} from './handlers.js'

beforeEach(() => {
  daemonPost.mockClear()
  daemonGet.mockClear()
})

const jobInfo = { jobInfo: { encryptId: 'job-1' } }

describe('写入包装：路径与载荷', () => {
  it('saveJobInfoFromRecommendPage', async () => {
    await saveJobInfoFromRecommendPage(null, jobInfo)
    expect(daemonPost).toHaveBeenCalledWith('/api/records/jobs', { _jobInfo: jobInfo })
  })

  it('saveChatStartupRecord', async () => {
    await saveChatStartupRecord(null, jobInfo, { encryptUserId: 'u1' }, { chatStartupFrom: 3 })
    expect(daemonPost).toHaveBeenCalledWith('/api/records/chat-startup', {
      _jobInfo: jobInfo,
      ctx: { encryptUserId: 'u1' },
      opts: { chatStartupFrom: 3 }
    })
  })

  it('saveChatStartupRecord 的 opts 可省略，默认空对象', async () => {
    await saveChatStartupRecord(null, jobInfo, { encryptUserId: 'u1' })
    expect(daemonPost).toHaveBeenCalledWith('/api/records/chat-startup', {
      _jobInfo: jobInfo,
      ctx: { encryptUserId: 'u1' },
      opts: {}
    })
  })

  it('saveUserInfo', async () => {
    await saveUserInfo(null, { encryptUserId: 'u1', name: '张三' })
    expect(daemonPost).toHaveBeenCalledWith('/api/records/user-info', {
      userInfo: { encryptUserId: 'u1', name: '张三' }
    })
  })

  it('saveMarkAsNotSuitRecord', async () => {
    await saveMarkAsNotSuitRecord(null, jobInfo, { encryptUserId: 'u1' }, { markReason: 'r' })
    expect(daemonPost).toHaveBeenCalledWith('/api/records/not-suit', {
      _jobInfo: jobInfo,
      ctx: { encryptUserId: 'u1' },
      opts: { markReason: 'r' }
    })
  })

  it('saveChatMessageRecord', async () => {
    await saveChatMessageRecord(null, [{ id: 1 }])
    expect(daemonPost).toHaveBeenCalledWith('/api/records/chat-messages', { records: [{ id: 1 }] })
  })

  it('saveGptCompletionRequestRecord', async () => {
    await saveGptCompletionRequestRecord(null, [{ id: 2 }])
    expect(daemonPost).toHaveBeenCalledWith('/api/records/llm-usage', { records: [{ id: 2 }] })
  })

  it('saveJobHireStatusRecord', async () => {
    await saveJobHireStatusRecord(null, { encryptJobId: 'job-1' })
    expect(daemonPost).toHaveBeenCalledWith('/api/records/hire-status', {
      record: { encryptJobId: 'job-1' }
    })
  })
})

describe('查询包装：路径与转义', () => {
  it('getNotSuitMarkRecordsInLastSomeDays 带 days', async () => {
    await getNotSuitMarkRecordsInLastSomeDays(null, 7)
    expect(daemonGet).toHaveBeenCalledWith('/api/records/not-suit/recent?days=7')
  })

  it('getChatStartupRecordsInLastSomeDays 的 days 默认 0', async () => {
    await getChatStartupRecordsInLastSomeDays(null)
    expect(daemonGet).toHaveBeenCalledWith('/api/records/chat-startup/recent?days=0')
  })

  it('getBossIdsByJobIds 把数组 JSON 化并 URL 转义', async () => {
    await getBossIdsByJobIds(null, ['a', 'b'])
    expect(daemonGet).toHaveBeenCalledWith(
      `/api/records/boss-ids?jobIds=${encodeURIComponent('["a","b"]')}`
    )
  })

  it('getJobHireStatusRecord 转义 id —— 含斜杠也不会把路径撑破', async () => {
    await getJobHireStatusRecord(null, 'a/b?c')
    expect(daemonGet).toHaveBeenCalledWith(`/api/records/hire-status/${encodeURIComponent('a/b?c')}`)
  })
})
