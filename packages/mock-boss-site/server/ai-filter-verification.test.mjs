import { describe, expect, it } from 'vitest'
import {
  buildDetailVerificationJobSnapshot,
  buildListVerificationJobSnapshot,
  buildVerificationCacheEntry
} from '../../geek-auto-start-chat-with-boss/ai-filter-verification-cache.mjs'
import { createAiFilterVerificationService } from './ai-filter-verification.mjs'

const llmConfig = {
  providerCompleteApiUrl: 'https://api.example.com/v1/chat/completions',
  providerApiSecret: 'secret',
  model: 'model-a'
}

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
  },
  {
    listItem: {
      encryptJobId: 'j2',
      brandName: 'B 公司',
      jobName: '后端开发',
      jobExperience: '3-5年',
      degreeName: '本科',
      salaryDesc: '20-30K',
      cityName: '上海'
    },
    detail: {
      jobInfo: {
        jobName: '后端开发',
        positionName: '后端开发',
        postDescription: '负责后端'
      },
      bossInfo: { activeTimeDesc: '本周活跃' }
    }
  }
]

function createFakeCache(seedEntries = []) {
  const store = new Map(seedEntries.map((entry) => [entry.cacheKey, entry.decision]))
  const calls = { getMany: 0, putMany: 0 }
  return {
    store,
    calls,
    async getMany(entries) {
      calls.getMany += 1
      const result = new Map()
      for (const entry of entries) {
        if (store.has(entry.cacheKey)) result.set(entry.cacheKey, store.get(entry.cacheKey))
      }
      return result
    },
    async putMany(entries) {
      calls.putMany += 1
      for (const entry of entries) store.set(entry.cacheKey, entry.decision)
    }
  }
}

function listEntry(job, decision) {
  return buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt: '只看前端',
    encryptJobId: job.listItem.encryptJobId,
    jobSnapshot: buildListVerificationJobSnapshot(job.listItem),
    decision
  })
}

function detailEntry(job, decision) {
  const view = {
    company: job.listItem.brandName,
    jobName: job.detail.jobInfo.jobName,
    positionName: job.detail.jobInfo.positionName,
    postDescription: job.detail.jobInfo.postDescription,
    activeTimeDesc: job.detail.bossInfo.activeTimeDesc,
    experience: job.listItem.jobExperience,
    degree: job.listItem.degreeName,
    salary: job.listItem.salaryDesc,
    city: job.listItem.cityName
  }
  return buildVerificationCacheEntry({
    stage: 'detail',
    llmConfig,
    prompt: '只看前端',
    encryptJobId: job.listItem.encryptJobId,
    jobSnapshot: buildDetailVerificationJobSnapshot(view),
    decision
  })
}

function createRequest(state) {
  const calls = { list: 0, detail: 0 }
  const request = async (_config, messages) => {
    const payload = JSON.parse(messages[1].content)
    if (Array.isArray(payload.职位列表)) {
      calls.list += 1
      await state.beforeList?.()
      const batch = payload.职位列表
      const match = []
      const mismatch = []
      for (const job of batch) {
        if (state.listMismatchIds?.includes(job.id)) {
          mismatch.push({
            index: job.index,
            score: 20,
            reasonType: 'city',
            explain: '城市不符',
            shouldMarkNotSuit: false
          })
        } else {
          match.push({ index: job.index, score: 85, explain: '列表命中' })
        }
      }
      return {
        choices: [
          {
            message: {
              content: JSON.stringify({ match, mismatch, unknown: [] })
            }
          }
        ]
      }
    }
    calls.detail += 1
    await state.beforeDetail?.()
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({ match: true, score: 90, explain: '详情命中' })
          }
        }
      ]
    }
  }
  return { request, calls }
}

async function waitFor(service, taskId, predicate) {
  for (let index = 0; index < 200; index += 1) {
    const task = service.getTask(taskId)
    if (task && predicate(task)) return task
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('等待任务状态超时')
}

function createService({ cache, request, state, options = {} } = {}) {
  return createAiFilterVerificationService({
    getDataset: () => ({ jobs }),
    readConfig: () => ({
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: state?.prompt ?? '只看前端'
    }),
    readLlm: () => (state?.llm === null ? null : llmConfig),
    cacheClient: cache,
    request,
    detailDelayMs: 0,
    batchSize: 20,
    logger: { warn() {} },
    ...options
  })
}

describe('AI 验证任务', () => {
  it('列表不通过不进入详情，列表通过才请求详情', async () => {
    const state = { prompt: '只看前端', listMismatchIds: ['j2'] }
    const cache = createFakeCache()
    const { request, calls } = createRequest(state)
    const service = createService({ cache, request, state })

    const created = await service.createTask({ jobIds: ['j1', 'j2'], scope: 'full' })
    expect(created.taskId).toBeTruthy()
    const task = await waitFor(service, created.taskId, (it) => it.status === 'completed')

    expect(calls.list).toBe(1)
    expect(calls.detail).toBe(1)
    expect(task.jobs.j1).toMatchObject({
      stage: 'detail',
      decision: { status: 'match', matchScore: 90 }
    })
    expect(task.jobs.j2).toMatchObject({
      stage: 'list',
      decision: { status: 'mismatch', reasonType: 'city' }
    })
    expect(task.counts).toMatchObject({ total: 2, done: 2 })
    expect(cache.calls.putMany).toBeGreaterThan(0)
  })

  it('任务进行中返回仍在评估的职位；不勾选缓存时跳过读取但仍回写', async () => {
    let releaseDetail
    const state = {
      prompt: '只看前端',
      listMismatchIds: ['j2'],
      beforeDetail: () =>
        new Promise((resolve) => {
          releaseDetail = resolve
        })
    }
    const cache = createFakeCache()
    const { request } = createRequest(state)
    const service = createService({ cache, request, state })

    const created = await service.createTask({ jobIds: ['j1', 'j2'], scope: 'full' })
    // 等详情请求真正挂起（j1 已通过列表、等待详情复核）
    for (let index = 0; index < 200 && !releaseDetail; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    const running = await service.getPreviewState()
    expect(running.task).toMatchObject({ status: 'running', useCache: true })
    expect(running.task.pendingJobIds).toEqual(['j1'])
    expect(cache.calls.getMany).toBeGreaterThan(0) // getPreviewState 的缓存刷新

    releaseDetail()
    await waitFor(service, created.taskId, (it) => it.status === 'completed')
    const done = await service.getPreviewState()
    expect(done.task).toMatchObject({ status: 'completed', pendingJobIds: [] })
  })

  it('不勾选缓存：任务不读缓存但新结果仍回写', async () => {
    const state = { prompt: '只看前端' }
    const cache = createFakeCache()
    const { request } = createRequest(state)
    const service = createService({ cache, request, state })

    const created = await service.createTask({
      jobIds: ['j1'],
      scope: 'list',
      useCache: false
    })
    await waitFor(service, created.taskId, (it) => it.status === 'completed')
    expect(cache.calls.getMany).toBe(0)
    expect(cache.calls.putMany).toBeGreaterThan(0)
    const preview = await service.getPreviewState()
    expect(preview.task).toMatchObject({ useCache: false, pendingJobIds: [] })
  })

  it('只做列表判定时不请求详情', async () => {
    const state = { prompt: '只看前端' }
    const cache = createFakeCache()
    const { request, calls } = createRequest(state)
    const service = createService({ cache, request, state })

    const created = await service.createTask({ jobIds: ['j1'], scope: 'list' })
    const task = await waitFor(service, created.taskId, (it) => it.status === 'completed')
    expect(calls.detail).toBe(0)
    expect(task.jobs.j1.stage).toBe('list')
  })

  it('进行中 Prompt 变化会取消后续请求', async () => {
    const state = { prompt: '只看前端' }
    const cache = createFakeCache()
    const { request, calls } = createRequest(state)
    state.beforeList = () => {
      state.prompt = '只看后端'
    }
    const service = createService({ cache, request, state })

    const created = await service.createTask({ jobIds: ['j1'], scope: 'full' })
    const task = await waitFor(service, created.taskId, (it) => it.status !== 'running')
    expect(task.status).toBe('cancelled')
    expect(calls.detail).toBe(0)
  })

  it('取消任务后不再发起详情请求', async () => {
    const state = { prompt: '只看前端' }
    let releaseList
    const listGate = new Promise((resolve) => {
      releaseList = resolve
    })
    state.beforeList = () => listGate
    const cache = createFakeCache()
    const { request, calls } = createRequest(state)
    const service = createService({ cache, request, state })

    const created = await service.createTask({ jobIds: ['j1'], scope: 'full' })
    expect(service.cancelTask(created.taskId)).toEqual({ ok: true })
    releaseList()
    const task = await waitFor(service, created.taskId, (it) => it.status !== 'running')
    expect(task.status).toBe('cancelled')
    expect(calls.detail).toBe(0)
  })

  it('相同 Prompt 与职位重复提交会合并到运行中的任务', async () => {
    const state = { prompt: '只看前端' }
    let release
    state.beforeList = () => new Promise((resolve) => {
      release = resolve
    })
    const cache = createFakeCache()
    const { request } = createRequest(state)
    const service = createService({ cache, request, state })

    const first = await service.createTask({ jobIds: ['j1'], scope: 'full' })
    const second = await service.createTask({ jobIds: ['j1'], scope: 'full' })
    expect(second.merged).toBe(true)
    expect(second.taskId).toBe(first.taskId)
    service.cancelTask(first.taskId)
    release()
    await waitFor(service, first.taskId, (it) => it.status !== 'running')
  })

  it('缺少可用模型或非 AI 模式时拒绝创建任务', async () => {
    const cache = createFakeCache()
    const noLlm = createService({ cache, request: async () => ({}), state: { llm: null } })
    expect(await noLlm.createTask({ jobIds: ['j1'] })).toEqual({ error: 'LLM_UNAVAILABLE' })

    const regex = createService({
      cache,
      request: async () => ({}),
      state: {},
      options: { readConfig: () => ({ jobFilterMatchType: 'regex' }) }
    })
    expect(await regex.createTask({ jobIds: ['j1'] })).toEqual({
      error: 'AI_FILTER_NOT_ENABLED'
    })
  })

  it('预览状态能从缓存恢复列表与详情结果', async () => {
    const cache = createFakeCache([
      listEntry(jobs[0], { status: 'match', matchScore: 80 }),
      detailEntry(jobs[0], { status: 'match', matchScore: 90 }),
      listEntry(jobs[1], { status: 'mismatch', matchScore: 20, reasonType: 'city' })
    ])
    const service = createService({ cache, request: async () => ({}), state: {} })
    const state = await service.getPreviewState()
    expect(state.promptHash).toBeTruthy()
    expect(state.jobs.j1).toMatchObject({
      stage: 'detail',
      status: 'done',
      decision: { status: 'match', matchScore: 90 }
    })
    expect(state.jobs.j2).toMatchObject({
      stage: 'list',
      status: 'done',
      decision: { status: 'mismatch' }
    })
  })
})

describe('AI 评估预检缓存计数', () => {
  it('列表与详情都命中：缓存命中按职位数计，不产生新增调用', async () => {
    const cache = createFakeCache([
      listEntry(jobs[0], { status: 'match', matchScore: 80 }),
      detailEntry(jobs[0], { status: 'match', matchScore: 90 }),
      listEntry(jobs[1], { status: 'mismatch', matchScore: 20, reasonType: 'city' })
    ])
    const service = createService({ cache, request: async () => ({}), state: {} })
    const plan = await service.preflight({ jobIds: ['j1', 'j2'], useCache: true })
    expect(plan).toMatchObject({
      total: 2,
      cachedCount: 2,
      requestPlan: { listBatches: 0, detailCalls: 0 }
    })
  })

  it('列表命中通过但详情未命中：计入新增详情调用', async () => {
    const cache = createFakeCache([
      listEntry(jobs[0], { status: 'match', matchScore: 80 })
    ])
    const service = createService({ cache, request: async () => ({}), state: {} })
    const plan = await service.preflight({ jobIds: ['j1'], useCache: true })
    expect(plan).toMatchObject({
      total: 1,
      cachedCount: 0,
      requestPlan: { listBatches: 0, detailCalls: 1 }
    })
  })

  it('列表命中不通过或信息不足：计入缓存命中且没有详情调用', async () => {
    const cache = createFakeCache([
      listEntry(jobs[1], { status: 'mismatch', matchScore: 20, reasonType: 'city' })
    ])
    const service = createService({ cache, request: async () => ({}), state: {} })
    const plan = await service.preflight({ jobIds: ['j2'], useCache: true })
    expect(plan).toMatchObject({
      total: 1,
      cachedCount: 1,
      requestPlan: { listBatches: 0, detailCalls: 0 }
    })
  })

  it('列表未命中：只计入列表批次，不猜详情调用', async () => {
    const cache = createFakeCache()
    const service = createService({ cache, request: async () => ({}), state: {} })
    const plan = await service.preflight({ jobIds: ['j1'], useCache: true })
    expect(plan).toMatchObject({
      total: 1,
      cachedCount: 0,
      requestPlan: { listBatches: 1, detailCalls: 0 }
    })
  })

  it('缓存读取失败：按未命中处理，不阻断预检', async () => {
    const failingCache = {
      async getMany() {
        throw new Error('boom')
      },
      async putMany() {}
    }
    const service = createService({
      cache: failingCache,
      request: async () => ({}),
      state: {}
    })
    const plan = await service.preflight({ jobIds: ['j1'], useCache: true })
    expect(plan).toMatchObject({
      total: 1,
      cachedCount: 0,
      requestPlan: { listBatches: 1, detailCalls: 0 }
    })
  })

  it('不勾选使用缓存：不读缓存，全部按新增列表批次计', async () => {
    const cache = createFakeCache([
      listEntry(jobs[0], { status: 'match', matchScore: 80 }),
      detailEntry(jobs[0], { status: 'match', matchScore: 90 })
    ])
    const service = createService({ cache, request: async () => ({}), state: {} })
    const plan = await service.preflight({ jobIds: ['j1'], useCache: false })
    expect(plan).toMatchObject({
      total: 1,
      cachedCount: 0,
      requestPlan: { listBatches: 1, detailCalls: 0 }
    })
  })
})
