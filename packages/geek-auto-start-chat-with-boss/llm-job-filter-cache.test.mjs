import { describe, expect, it } from 'vitest'
import {
  buildDetailVerificationJobSnapshot,
  buildListVerificationJobSnapshot,
  buildVerificationCacheEntry
} from './ai-filter-verification-cache.mjs'
import {
  DEFAULT_LLM_LIST_BATCH_SIZE,
  classifyJobDetailWithCache,
  classifyJobListWithCache,
  normalizeJobFilterListBatchSize,
  splitIntoBatches
} from './llm-job-filter-cache.mjs'

const llmConfig = {
  providerCompleteApiUrl: 'https://api.example.com/v1/chat/completions',
  providerApiSecret: 'secret',
  model: 'model-a'
}
const prompt = '只看北京的前端'

const jobs = [
  {
    encryptJobId: 'j1',
    brandName: 'A 公司',
    jobName: '前端开发',
    jobExperience: '3-5年',
    degreeName: '本科',
    salaryDesc: '20-30K',
    cityName: '北京'
  },
  {
    encryptJobId: 'j2',
    brandName: 'B 公司',
    jobName: '后端开发',
    jobExperience: '3-5年',
    degreeName: '本科',
    salaryDesc: '20-30K',
    cityName: '上海'
  }
]

const detailJob = {
  company: 'A 公司',
  jobName: '前端开发',
  positionName: '前端开发',
  postDescription: '负责前端',
  activeTimeDesc: '今日活跃',
  experience: '3-5年',
  degree: '本科',
  salary: '20-30K',
  city: '北京'
}

function listCacheEntry(job, decision = { status: 'match', matchScore: 70 }) {
  return buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt,
    encryptJobId: job.encryptJobId,
    jobSnapshot: buildListVerificationJobSnapshot(job),
    decision
  })
}

function detailCacheEntry(decision = { status: 'match', matchScore: 70 }) {
  return buildVerificationCacheEntry({
    stage: 'detail',
    llmConfig,
    prompt,
    encryptJobId: 'j1',
    jobSnapshot: buildDetailVerificationJobSnapshot(detailJob),
    decision
  })
}

function createFakeCache(seedEntries = []) {
  const store = new Map(seedEntries.map((entry) => [entry.cacheKey, entry.decision]))
  const calls = { getMany: [], putMany: [] }
  return {
    store,
    calls,
    async getMany(entries) {
      calls.getMany.push(entries.map((entry) => entry.cacheKey))
      const result = new Map()
      for (const entry of entries) {
        if (store.has(entry.cacheKey)) result.set(entry.cacheKey, store.get(entry.cacheKey))
      }
      return result
    },
    async putMany(entries) {
      calls.putMany.push(entries)
      for (const entry of entries) store.set(entry.cacheKey, entry.decision)
    }
  }
}

function createListRequest(calls) {
  return async (_config, messages) => {
    calls.push(messages)
    const payload = JSON.parse(messages[1].content)
    const batch = payload.职位列表
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({
              match: batch.map((job) => ({
                index: job.index,
                score: 80,
                explain: `命中 ${job.id}`
              })),
              mismatch: [],
              unknown: []
            })
          }
        }
      ]
    }
  }
}

function createDetailRequest(calls) {
  return async (_config, messages) => {
    calls.push(messages)
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({
              match: true,
              score: 88,
              explain: '详情匹配'
            })
          }
        }
      ]
    }
  }
}

describe('classifyJobListWithCache', () => {
  it('命中缓存的职位不请求模型，未命中项才组批并回写', async () => {
    const cache = createFakeCache([listCacheEntry(jobs[0], { status: 'mismatch', matchScore: 20 })])
    const requests = []
    const result = await classifyJobListWithCache({
      jobs,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })

    expect(requests).toHaveLength(1)
    expect(result.cachedCount).toBe(1)
    expect(result.requestedCount).toBe(1)
    expect(result.sources).toEqual(['cache', 'fresh'])
    expect(result.decisions[0]).toMatchObject({ status: 'mismatch', matchScore: 20 })
    expect(result.decisions[1]).toMatchObject({ status: 'match', matchScore: 80 })
    expect(cache.calls.putMany).toHaveLength(1)
    expect(cache.calls.putMany[0]).toHaveLength(1)
  })

  it('简历内容变化后同一 Prompt 不复用旧缓存', async () => {
    const cache = createFakeCache([listCacheEntry(jobs[0], { status: 'mismatch', matchScore: 20 })])
    const requests = []
    const result = await classifyJobListWithCache({
      jobs: [jobs[0]],
      llmConfig,
      prompt,
      resumeMarkdown: '# 姓名\n张三',
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })

    expect(result.cachedCount).toBe(0)
    expect(requests).toHaveLength(1)
    expect(JSON.parse(requests[0][1].content).我的简历).toContain('张三')
  })

  it('未启用简历时仍可复用旧缓存', async () => {
    const cache = createFakeCache([listCacheEntry(jobs[0], { status: 'mismatch', matchScore: 20 })])
    const requests = []
    const result = await classifyJobListWithCache({
      jobs: [jobs[0]],
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })

    expect(result.cachedCount).toBe(1)
    expect(requests).toHaveLength(0)
  })

  it('全部命中时完全不调用模型', async () => {
    const cache = createFakeCache([listCacheEntry(jobs[0]), listCacheEntry(jobs[1])])
    const requests = []
    const result = await classifyJobListWithCache({
      jobs,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(0)
    expect(result).toMatchObject({ cachedCount: 2, requestedCount: 0 })
    expect(result.sources).toEqual(['cache', 'cache'])
    expect(cache.calls.putMany).toHaveLength(0)
  })

  it('关闭缓存时全部请求模型且不读写缓存', async () => {
    const cache = createFakeCache()
    const requests = []
    await classifyJobListWithCache({
      jobs,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: false,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(1)
    expect(cache.calls.getMany).toHaveLength(0)
    expect(cache.calls.putMany).toHaveLength(0)
  })

  it('跳过缓存读取但仍回写：全部请求模型并刷新缓存', async () => {
    const cache = createFakeCache([
      listCacheEntry(jobs[0], { status: 'mismatch', matchScore: 20 })
    ])
    const requests = []
    const result = await classifyJobListWithCache({
      jobs,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      skipCacheRead: true,
      logger: { warn() {} }
    })
    expect(cache.calls.getMany).toHaveLength(0)
    expect(requests).toHaveLength(1)
    expect(result).toMatchObject({ cachedCount: 0, requestedCount: 2 })
    expect(result.sources).toEqual(['fresh', 'fresh'])
    expect(cache.calls.putMany).toHaveLength(1)
    expect(cache.calls.putMany[0]).toHaveLength(2)
    // 新结果覆盖旧缓存
    expect(cache.store.get(listCacheEntry(jobs[0]).cacheKey)).toMatchObject({ matchScore: 80 })
  })

  it('缓存读写抛错时仍完成判定', async () => {
    const warnings = []
    const cache = {
      async getMany() {
        throw new Error('read failed')
      },
      async putMany() {
        throw new Error('write failed')
      }
    }
    const requests = []
    const result = await classifyJobListWithCache({
      jobs,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn: (message) => warnings.push(message) }
    })
    expect(requests).toHaveLength(1)
    expect(result.decisions).toHaveLength(2)
    expect(warnings.length).toBe(2)
  })

  it('回写缓存时剔除思考内容', async () => {
    const cache = createFakeCache()
    await classifyJobListWithCache({
      jobs: [jobs[0]],
      llmConfig,
      prompt,
      request: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                match: [{ index: 0, score: 90, explain: 'ok' }]
              }),
              reasoning_content: 'private reasoning'
            }
          }
        ]
      }),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })
    expect(JSON.stringify(cache.calls.putMany[0])).not.toContain('private reasoning')
  })
})

function makeJobs(count) {
  return Array.from({ length: count }, (_, index) => ({
    encryptJobId: `j${index + 1}`,
    brandName: `公司 ${index + 1}`,
    jobName: '前端开发',
    jobExperience: '3-5年',
    degreeName: '本科',
    salaryDesc: '20-30K',
    cityName: '北京'
  }))
}

describe('列表判定分批', () => {
  it('splitIntoBatches 按批大小切分，空数组返回空', () => {
    expect(splitIntoBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(splitIntoBatches([], 2)).toEqual([])
    expect(splitIntoBatches([1, 2], 0)).toEqual([[1, 2]])
    expect(DEFAULT_LLM_LIST_BATCH_SIZE).toBe(15)
  })

  it('每次分析职位数：无效值（0/负数/小数/非数字/缺失）一律回落 15', () => {
    expect(normalizeJobFilterListBatchSize(10)).toBe(10)
    expect(normalizeJobFilterListBatchSize('8')).toBe(8)
    expect(normalizeJobFilterListBatchSize(0)).toBe(15)
    expect(normalizeJobFilterListBatchSize(-3)).toBe(15)
    expect(normalizeJobFilterListBatchSize(3.5)).toBe(15)
    expect(normalizeJobFilterListBatchSize('abc')).toBe(15)
    expect(normalizeJobFilterListBatchSize(null)).toBe(15)
    expect(normalizeJobFilterListBatchSize(undefined)).toBe(15)
  })

  it('未开启缓存时超过一批会分多次请求，并按原顺序合并决策', async () => {
    const many = makeJobs(30)
    const requests = []
    const result = await classifyJobListWithCache({
      jobs: many,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheEnabled: false,
      batchSize: 15,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(2)
    expect(
      requests.map((messages) => JSON.parse(messages[1].content).职位列表.length)
    ).toEqual([15, 15])
    expect(result.requestedCount).toBe(30)
    expect(result.decisions).toHaveLength(30)
    expect(result.decisions.map((decision) => decision.explain)).toEqual(
      many.map((_, index) => `命中 j${index + 1}`)
    )
  })

  it('缓存命中项不参与分批，未命中项按批请求并逐批回写', async () => {
    const many = makeJobs(30)
    const cachedJobs = many.slice(0, 5)
    const cache = createFakeCache(cachedJobs.map((job) => listCacheEntry(job)))
    const requests = []
    const result = await classifyJobListWithCache({
      jobs: many,
      llmConfig,
      prompt,
      request: createListRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      batchSize: 15,
      logger: { warn() {} }
    })

    expect(requests).toHaveLength(2)
    expect(
      requests.map((messages) => JSON.parse(messages[1].content).职位列表.length)
    ).toEqual([15, 10])
    expect(result).toMatchObject({ cachedCount: 5, requestedCount: 25 })
    expect(result.sources.slice(0, 5)).toEqual(Array(5).fill('cache'))
    expect(result.sources.slice(5)).toEqual(Array(25).fill('fresh'))
    expect(cache.calls.putMany).toHaveLength(2)
    expect(cache.calls.putMany.map((entries) => entries.length)).toEqual([15, 10])
  })

  it('onResponse 每批调用一次，拿到的是该批职位', async () => {
    const many = makeJobs(30)
    const seenBatchSizes = []
    await classifyJobListWithCache({
      jobs: many,
      llmConfig,
      prompt,
      request: createListRequest([]),
      cacheEnabled: false,
      batchSize: 15,
      logger: { warn() {} },
      onResponse: (response) => seenBatchSizes.push(response.jobs.length)
    })
    expect(seenBatchSizes).toEqual([15, 15])
  })

  it('第二批失败时整次判定抛错，已成功批次仍已回写', async () => {
    const many = makeJobs(30)
    const cache = createFakeCache()
    const baseRequest = createListRequest([])
    let call = 0
    const request = async (...args) => {
      call += 1
      if (call >= 2) throw new Error('boom')
      return baseRequest(...args)
    }
    await expect(
      classifyJobListWithCache({
        jobs: many,
        llmConfig,
        prompt,
        request,
        cacheClient: cache,
        cacheEnabled: true,
        batchSize: 15,
        retryDelayMs: 0,
        logger: { error() {}, warn() {} }
      })
    ).rejects.toThrow('AI 职位筛选请求失败')
    expect(cache.calls.putMany).toHaveLength(1)
    expect(cache.calls.putMany[0]).toHaveLength(15)
  })
})

describe('classifyJobDetailWithCache', () => {
  it('命中缓存时不调用模型', async () => {
    const cache = createFakeCache([detailCacheEntry({ status: 'match', matchScore: 77 })])
    const requests = []
    const result = await classifyJobDetailWithCache({
      job: detailJob,
      encryptJobId: 'j1',
      llmConfig,
      prompt,
      request: createDetailRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(0)
    expect(result).toMatchObject({ cached: true })
    expect(result.decision).toMatchObject({ status: 'match', matchScore: 77 })
  })

  it('未命中时请求模型并回写', async () => {
    const cache = createFakeCache()
    const requests = []
    const result = await classifyJobDetailWithCache({
      job: detailJob,
      encryptJobId: 'j1',
      llmConfig,
      prompt,
      request: createDetailRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(1)
    expect(result).toMatchObject({ cached: false })
    expect(result.decision).toMatchObject({ status: 'match', matchScore: 88 })
    expect(cache.calls.putMany[0]).toHaveLength(1)
  })

  it('跳过缓存读取但仍回写：请求模型并刷新缓存', async () => {
    const cache = createFakeCache([detailCacheEntry({ status: 'match', matchScore: 77 })])
    const requests = []
    const result = await classifyJobDetailWithCache({
      job: detailJob,
      encryptJobId: 'j1',
      llmConfig,
      prompt,
      request: createDetailRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      skipCacheRead: true,
      logger: { warn() {} }
    })
    expect(cache.calls.getMany).toHaveLength(0)
    expect(requests).toHaveLength(1)
    expect(result).toMatchObject({ cached: false })
    expect(result.decision).toMatchObject({ matchScore: 88 })
    expect(cache.calls.putMany).toHaveLength(1)
    expect(cache.store.get(detailCacheEntry().cacheKey)).toMatchObject({ matchScore: 88 })
  })

  it('Prompt 或职位变化后不复用旧缓存', async () => {
    const cache = createFakeCache([detailCacheEntry()])
    const requests = []
    await classifyJobDetailWithCache({
      job: { ...detailJob, postDescription: '负责后端' },
      encryptJobId: 'j1',
      llmConfig,
      prompt,
      request: createDetailRequest(requests),
      cacheClient: cache,
      cacheEnabled: true,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(1)
  })

  it('关闭缓存时全部请求模型且不读写缓存', async () => {
    const cache = createFakeCache([detailCacheEntry()])
    const requests = []
    await classifyJobDetailWithCache({
      job: detailJob,
      encryptJobId: 'j1',
      llmConfig,
      prompt,
      request: createDetailRequest(requests),
      cacheClient: cache,
      cacheEnabled: false,
      logger: { warn() {} }
    })
    expect(requests).toHaveLength(1)
    expect(cache.calls.getMany).toHaveLength(0)
    expect(cache.calls.putMany).toHaveLength(0)
  })
})
