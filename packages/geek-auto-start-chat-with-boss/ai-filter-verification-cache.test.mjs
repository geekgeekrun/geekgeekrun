import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import {
  buildDetailVerificationJobSnapshot,
  buildListVerificationJobSnapshot,
  buildVerificationCacheEntry,
  computeVerificationPromptHash,
  createAiFilterVerificationCacheClient,
  readDaemonEndpointFromRuntime,
  sanitizeVerificationDecision
} from './ai-filter-verification-cache.mjs'

const llmConfig = {
  providerCompleteApiUrl: 'https://api.example.com/v1/chat/completions',
  providerApiSecret: 'secret-should-never-be-cached',
  model: 'model-a'
}

const listJob = {
  encryptJobId: 'job-1',
  brandName: 'A 公司',
  jobName: '前端开发',
  jobExperience: '3-5年',
  degreeName: '本科',
  salaryDesc: '20-30K',
  cityName: '北京'
}

function buildListEntry(overrides = {}) {
  return buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt: '只看北京的前端',
    encryptJobId: listJob.encryptJobId,
    jobSnapshot: buildListVerificationJobSnapshot(listJob),
    decision: { status: 'match', reasonType: 'other', matchScore: 88 },
    ...overrides
  })
}

afterEach(() => {
  delete process.env.GEEKGEEKRUN_DRY_RUN
})

describe('buildVerificationCacheEntry', () => {
  it('相同内容得到相同 key', () => {
    expect(buildListEntry().cacheKey).toBe(buildListEntry().cacheKey)
  })

  it('Prompt、模型或任一职位字段变化都会得到不同 key', () => {
    const base = buildListEntry().cacheKey
    expect(buildListEntry({ prompt: '只看上海的前端' }).cacheKey).not.toBe(base)
    expect(
      buildListEntry({ llmConfig: { ...llmConfig, model: 'model-b' } }).cacheKey
    ).not.toBe(base)
    expect(
      buildListEntry({
        jobSnapshot: buildListVerificationJobSnapshot({ ...listJob, salaryDesc: '30-40K' })
      }).cacheKey
    ).not.toBe(base)
  })

  it('resumeHash 参与缓存键，简历变化不复用旧结果', () => {
    const base = buildListEntry({ resumeHash: 'hash-a' }).cacheKey
    expect(buildListEntry({ resumeHash: 'hash-b' }).cacheKey).not.toBe(base)
    expect(buildListEntry({ resumeHash: '' }).cacheKey).not.toBe(base)
  })

  it('provider origin 变化产生不同 key，但路径不影响', () => {
    const base = buildListEntry().cacheKey
    const differentOrigin = buildListEntry({
      llmConfig: {
        ...llmConfig,
        providerCompleteApiUrl: 'https://other.example.com/v1/chat/completions'
      }
    }).cacheKey
    const differentPath = buildListEntry({
      llmConfig: {
        ...llmConfig,
        providerCompleteApiUrl: 'https://api.example.com/v2/chat'
      }
    }).cacheKey
    expect(differentOrigin).not.toBe(base)
    expect(differentPath).toBe(base)
  })

  it('详情快照截断职位描述，与模型输入口径一致', () => {
    const snapshot = buildDetailVerificationJobSnapshot({
      company: 'A',
      jobName: '前端',
      positionName: '前端开发',
      postDescription: 'x'.repeat(5000),
      activeTimeDesc: '今日活跃',
      experience: '3-5年',
      degree: '本科',
      salary: '20-30K',
      city: '北京'
    })
    expect(snapshot.postDescription).toHaveLength(4000)
  })
})

describe('sanitizeVerificationDecision', () => {
  it('只保留判定字段，不泄漏思考内容与密钥', () => {
    const sanitized = sanitizeVerificationDecision({
      status: 'match',
      matchScore: 90,
      explain: '匹配',
      reason: '',
      reasonType: 'other',
      shouldMarkNotSuit: false,
      thinkingContent: 'private reasoning',
      providerApiSecret: 'secret'
    })
    expect(sanitized).toEqual({
      status: 'match',
      matchScore: 90,
      explain: '匹配',
      reason: '',
      reasonType: 'other',
      shouldMarkNotSuit: false
    })
    expect(JSON.stringify(sanitized)).not.toContain('private reasoning')
    expect(JSON.stringify(sanitized)).not.toContain('secret')
  })

  it('Prompt 哈希对首尾空白不敏感', () => {
    expect(computeVerificationPromptHash('  只看北京  ')).toBe(
      computeVerificationPromptHash('只看北京')
    )
  })
})

describe('createAiFilterVerificationCacheClient', () => {
  it('批量读取解析命中项，损坏条目按未命中处理', async () => {
    const calls = []
    const client = createAiFilterVerificationCacheClient({
      readEndpoint: () => ({ endpoint: 'http://127.0.0.1:1', token: 't' }),
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) })
        return {
          ok: true,
          async json() {
            return {
              entries: [
                {
                  cacheKey: 'k1',
                  decisionJson: JSON.stringify({ status: 'match', matchScore: 80 })
                },
                { cacheKey: 'k2', decisionJson: '{not-json' }
              ]
            }
          }
        }
      }
    })
    const result = await client.getMany(['k1', 'k2', { cacheKey: 'k3' }])
    expect(calls[0].url).toContain('/api/filter-verification/cache/batch-get')
    expect(calls[0].body.keys).toEqual(['k1', 'k2', 'k3'])
    expect(result.get('k1')).toEqual({ status: 'match', matchScore: 80 })
    expect(result.has('k2')).toBe(false)
  })

  it('写入时只发送白名单字段，decision 序列化为 JSON', async () => {
    const calls = []
    const client = createAiFilterVerificationCacheClient({
      readEndpoint: () => ({ endpoint: 'http://127.0.0.1:1', token: 't' }),
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) })
        return { ok: true, async json() { return {} } }
      }
    })
    const entry = buildListEntry({
      decision: { status: 'match', thinkingContent: 'private', providerApiSecret: 'secret' }
    })
    await client.putMany([entry])
    expect(calls[0].url).toContain('/upsert')
    const sent = calls[0].body.entries[0]
    expect(sent.cacheKey).toBe(entry.cacheKey)
    expect(sent.decisionJson).not.toContain('private')
    expect(sent.decisionJson).not.toContain('secret')
    expect(sent).not.toHaveProperty('providerApiSecret')
  })

  it('daemon 不可达时读取返回空 Map，写入不抛错', async () => {
    const client = createAiFilterVerificationCacheClient({
      readEndpoint: () => null,
      fetchImpl: async () => {
        throw new Error('should not be called')
      }
    })
    await expect(client.getMany(['k1'])).resolves.toEqual(new Map())
    await expect(client.putMany([buildListEntry()])).resolves.toBeUndefined()
  })

  it('dry-run 下仍读写缓存（缓存不是业务数据）', async () => {
    process.env.GEEKGEEKRUN_DRY_RUN = '1'
    let calls = 0
    const client = createAiFilterVerificationCacheClient({
      readEndpoint: () => ({ endpoint: 'http://127.0.0.1:1', token: 't' }),
      fetchImpl: async () => {
        calls += 1
        return { ok: true, async json() { return { entries: [] } } }
      }
    })
    await client.getMany(['k1'])
    await client.putMany([buildListEntry()])
    expect(calls).toBe(2)
  })

  it('daemon 返回非 2xx 时按未命中处理', async () => {
    const client = createAiFilterVerificationCacheClient({
      readEndpoint: () => ({ endpoint: 'http://127.0.0.1:1', token: 't' }),
      fetchImpl: async () => ({ ok: false, status: 500 })
    })
    await expect(client.getMany(['k1'])).resolves.toEqual(new Map())
  })
})

describe('readDaemonEndpointFromRuntime', () => {
  it('从运行时目录读取锁文件', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cache-lock-'))
    fs.mkdirSync(path.join(home, 'run'), { recursive: true })
    fs.writeFileSync(
      path.join(home, 'run', 'daemon.lock'),
      JSON.stringify({ port: 12345, token: 'token-1' })
    )
    expect(readDaemonEndpointFromRuntime(home)).toEqual({
      endpoint: 'http://127.0.0.1:12345',
      token: 'token-1'
    })
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('锁文件缺失或非法时返回 null', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cache-lock-'))
    expect(readDaemonEndpointFromRuntime(home)).toBeNull()
    fs.rmSync(home, { recursive: true, force: true })
  })
})
