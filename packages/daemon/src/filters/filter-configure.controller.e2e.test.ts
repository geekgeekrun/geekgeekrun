import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * `/api/filters/configure` 端到端：只覆盖不依赖外部模型的路径。
 *
 * - ai 模式不需要调用模型，只校验 llm.json 是否可用；
 * - regex 模式会真的请求大模型，e2e 不碰网络——生成器的纯函数与字段收尾分别在
 *   `filter-rule-generator.test.mjs` 与 `filter-configure.test.ts` 覆盖。
 */

let daemon: DaemonServiceHandle
let runtimeDir: string
let prev: string | undefined

beforeAll(async () => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-filter-cfg-e2e-'))
  process.env[RUNTIME_DIR_ENV_KEY] = runtimeDir
  daemon = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(runtimeDir, 'run', 'daemon.lock'),
    keepAlive: true
  })
})

afterAll(async () => {
  try {
    await daemon.close()
  } catch {
    /* 已关 */
  }
  if (prev === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prev
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

const api = (p: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${daemon.port}${p}`, {
    ...init,
    headers: {
      authorization: `Bearer ${daemon.token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {})
    }
  })

const post = (body: unknown) =>
  api('/api/filters/configure', { method: 'POST', body: JSON.stringify(body) })

describe('POST /api/filters/configure', () => {
  it('无令牌 → 401', async () => {
    const res = await fetch(`http://127.0.0.1:${daemon.port}/api/filters/configure`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'x', matchType: 'ai' })
    })
    expect(res.status).toBe(401)
  })

  it('缺 prompt 或 matchType 非法 → 400', async () => {
    expect((await post({})).status).toBe(400)
    expect((await post({ prompt: '  ', matchType: 'ai' })).status).toBe(400)
    expect((await post({ prompt: 'x', matchType: 'llm' })).status).toBe(400)
    expect((await post({ prompt: 'x' })).status).toBe(400)
  })

  it('没有可用 llm.json → 409 LLM_CONFIG_MISSING', async () => {
    const res = await post({ prompt: '杭州 前端', matchType: 'ai' })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.code).toBe('LLM_CONFIG_MISSING')
  })

  it('AI 模式：写入 jobFilterLlmPrompt 并切换匹配方式', async () => {
    fs.mkdirSync(path.join(runtimeDir, 'config'), { recursive: true })
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'llm.json'),
      JSON.stringify([
        {
          providerCompleteApiUrl: 'https://example.invalid/v1',
          providerApiSecret: 'test-secret',
          model: 'test-model',
          enabled: true
        }
      ])
    )
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify({ expectCityList: ['北京'], autoReminder: { rechatLimitDay: 21 } })
    )

    const res = await post({ prompt: '杭州 前端 25-40K', matchType: 'ai' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ matchType: 'ai' })

    const boss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(boss.jobFilterMatchType).toBe('ai')
    expect(boss.jobFilterLlmPrompt).toBe('杭州 前端 25-40K')
    expect(boss.expectCityList).toEqual(['北京'])
    expect(boss.autoReminder).toEqual({ rechatLimitDay: 21 })
  })
})
