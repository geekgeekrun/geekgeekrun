import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockApiHandler } from './mock-api-plugin.mjs'
import { resetSimulationProgress, setSimulationRunning } from './simulation-state.mjs'

let server = null

afterEach(async () => {
  setSimulationRunning(false)
  resetSimulationProgress()
  if (!server) return
  await new Promise((resolve) => server.close(resolve))
  server = null
})

const jobs = [
  {
    listItem: {
      encryptJobId: 'j1',
      brandName: 'A 公司',
      jobName: '前端开发',
      jobExperience: '3-5年',
      degreeName: '本科',
      salaryDesc: '20-30K',
      cityName: '北京'
    },
    detail: {
      jobInfo: {
        jobName: '前端开发',
        positionName: '前端开发',
        postDescription: '负责前端'
      },
      bossInfo: { activeTimeDesc: '今日活跃' }
    }
  }
]

const fakeAi = {
  async preflight({ jobIds }) {
    if (jobIds?.includes('missing')) return { error: 'NO_VALID_JOBS' }
    return {
      promptHash: 'prompt-hash',
      total: jobIds?.length ?? 0,
      cachedCount: 1,
      requestPlan: { listBatches: 1, detailCalls: 1 }
    }
  },
  async createTask({ jobIds }) {
    if (jobIds?.includes('missing')) return { error: 'NO_VALID_JOBS' }
    return {
      taskId: 'task-1',
      promptHash: 'prompt-hash',
      status: 'running',
      cachedCount: 1,
      requestPlan: { listBatches: 1, detailCalls: 1 }
    }
  },
  getTask(taskId) {
    if (taskId !== 'task-1') return null
    return { taskId, status: 'running', jobs: {}, counts: { total: 1, done: 0 } }
  },
  cancelTask(taskId) {
    return { ok: taskId === 'task-1' }
  },
  async getPreviewState() {
    return { promptHash: 'prompt-hash', mode: 'ai', jobs: {} }
  }
}

async function startServer(handler) {
  server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).then((handled) => {
      if (!handled) {
        res.statusCode = 404
        res.end('not handled')
      }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${server.address().port}`
}

async function requestJson(baseUrl, pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, options)
  let json = null
  try {
    json = await response.json()
  } catch {
    // 非 JSON
  }
  return { status: response.status, json }
}

function createHandler() {
  return createMockApiHandler({
    getDataset: () => ({ jobs, source: 'json', total: 1 }),
    aiVerification: fakeAi
  })
}

describe('mock API handler', () => {
  it('创建、查询与取消 AI 验证任务', async () => {
    const baseUrl = await startServer(createHandler())
    const created = await requestJson(baseUrl, '/mock/ai-filter-verification', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobIds: ['j1'], scope: 'full' })
    })
    expect(created.status).toBe(200)
    expect(created.json.zpData.taskId).toBe('task-1')
    expect(created.json.zpData.requestPlan).toEqual({ listBatches: 1, detailCalls: 1 })

    const got = await requestJson(baseUrl, '/mock/ai-filter-verification?taskId=task-1')
    expect(got.status).toBe(200)
    expect(got.json.zpData).toMatchObject({ taskId: 'task-1', status: 'running' })

    const missing = await requestJson(baseUrl, '/mock/ai-filter-verification?taskId=nope')
    expect(missing.status).toBe(404)

    const cancelled = await requestJson(baseUrl, '/mock/ai-filter-verification/cancel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ taskId: 'task-1' })
    })
    expect(cancelled.status).toBe(200)
    expect(cancelled.json.zpData.ok).toBe(true)
  })

  it('预检返回缓存命中与预计调用数，不启动任务', async () => {
    const baseUrl = await startServer(createHandler())
    const result = await requestJson(baseUrl, '/mock/ai-filter-verification/preflight', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobIds: ['j1'] })
    })
    expect(result.status).toBe(200)
    expect(result.json.zpData).toEqual({
      promptHash: 'prompt-hash',
      total: 1,
      cachedCount: 1,
      requestPlan: { listBatches: 1, detailCalls: 1 }
    })
  })

  it('缺少模型等业务错误返回 400 与可读文案', async () => {
    const baseUrl = await startServer(createHandler())
    const result = await requestJson(baseUrl, '/mock/ai-filter-verification', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobIds: ['missing'] })
    })
    expect(result.status).toBe(400)
    expect(result.json).toMatchObject({
      error: 'NO_VALID_JOBS',
      message: '没有可评估的职位'
    })
  })

  it('非法请求体返回 400', async () => {
    const baseUrl = await startServer(createHandler())
    const result = await requestJson(baseUrl, '/mock/ai-filter-verification', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{oops'
    })
    expect(result.status).toBe(400)
  })

  it('筛选预览附带 AI 验证状态', async () => {
    const baseUrl = await startServer(createHandler())
    const result = await requestJson(baseUrl, '/mock/filter-preview')
    expect(result.status).toBe(200)
    expect(result.json.zpData.aiVerification).toEqual({
      promptHash: 'prompt-hash',
      mode: 'ai',
      jobs: {}
    })
  })

  it('模拟运行状态默认关闭，可由主进程置真/置假', async () => {
    const baseUrl = await startServer(createHandler())
    const initial = await requestJson(baseUrl, '/mock/filter-preview')
    expect(initial.json.zpData.simulationRunning).toBe(false)

    const started = await requestJson(baseUrl, '/mock/simulation-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ running: true })
    })
    expect(started.status).toBe(200)
    expect(started.json.zpData.running).toBe(true)

    const running = await requestJson(baseUrl, '/mock/filter-preview')
    expect(running.json.zpData.simulationRunning).toBe(true)

    const stopped = await requestJson(baseUrl, '/mock/simulation-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ running: false })
    })
    expect(stopped.status).toBe(200)
    expect(stopped.json.zpData.running).toBe(false)
  })

  it('非法的模拟运行状态请求返回 400', async () => {
    const baseUrl = await startServer(createHandler())
    const result = await requestJson(baseUrl, '/mock/simulation-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ running: 'yes' })
    })
    expect(result.status).toBe(400)
  })

  it('接收并回显满足不变量的评估进度', async () => {
    const baseUrl = await startServer(createHandler())
    await requestJson(baseUrl, '/mock/simulation-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ running: true })
    })
    const progress = { evaluating: 2, pending: 3, completed: 5, total: 10, cached: 2, fresh: 3 }
    const posted = await requestJson(baseUrl, '/mock/simulation-progress', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(progress)
    })
    expect(posted.status).toBe(200)
    expect(posted.json.zpData).toEqual(progress)

    const preview = await requestJson(baseUrl, '/mock/filter-preview')
    expect(preview.json.zpData.simulationProgress).toEqual(progress)
    const state = await requestJson(baseUrl, '/mock/state')
    expect(state.json.simulationProgress).toEqual(progress)
  })

  it('拒绝负数、缺字段与不变量不成立的进度', async () => {
    const baseUrl = await startServer(createHandler())
    const invalidList = [
      { evaluating: -1, pending: 0, completed: 1, total: 1, cached: 1, fresh: 0 },
      { evaluating: 0, pending: 0, completed: 0, total: 0, cached: 0 },
      { evaluating: 1, pending: 0, completed: 1, total: 1, cached: 1, fresh: 0 },
      { evaluating: 0, pending: 0, completed: 2, total: 1, cached: 2, fresh: 0 }
    ]
    for (const progress of invalidList) {
      const result = await requestJson(baseUrl, '/mock/simulation-progress', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(progress)
      })
      expect(result.status).toBe(400)
    }
  })

  it('保留 mock 状态与 wapi 端点', async () => {
    const baseUrl = await startServer(createHandler())
    const state = await requestJson(baseUrl, '/mock/state')
    expect(state.json).toMatchObject({ source: 'json', total: 1 })
    const list = await requestJson(
      baseUrl,
      '/wapi/zpgeek/pc/recommend/job/list.json?page=1&pageSize=10'
    )
    expect(list.status).toBe(200)
    expect(list.json.zpData.jobList).toHaveLength(1)
    const detail = await requestJson(baseUrl, '/wapi/zpgeek/job/detail.json?jobId=j1')
    expect(detail.status).toBe(200)
    expect(detail.json.zpData.jobInfo.jobName).toBe('前端开发')
  })
})
