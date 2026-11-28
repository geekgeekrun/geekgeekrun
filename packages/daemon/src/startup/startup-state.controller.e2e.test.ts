import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'

/** `/api/startup-state` 端到端：真实 Nest + 真实运行时目录 */

const SENSITIVE_MARKER = 'GGR_STARTUP_SENSITIVE_9c4e1d'

let daemon: DaemonServiceHandle
let runtimeDir: string
let prev: string | undefined

beforeAll(async () => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-startup-e2e-'))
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

describe('GET /api/startup-state', () => {
  it('无令牌 → 401', async () => {
    const res = await fetch(`http://127.0.0.1:${daemon.port}/api/startup-state`)
    expect(res.status).toBe(401)
  })

  it('协议标记与 boss.json 都缺失 → false / false', async () => {
    const body = await (await api('/api/startup-state')).json()
    expect(body.agreementAccepted).toBe(false)
    expect(body.llmConfigured).toBe(false)
    expect(body.filters.configured).toBe(false)
    expect(body.filters.matchType).toBe('regex')
    expect(body.filters.salary.types).toEqual([1])
    expect(body.filters.salary.unit).toBe('K/月')
  })

  it('写入协议标记与筛选条件后返回摘要', async () => {
    fs.mkdirSync(path.join(runtimeDir, 'storage'), { recursive: true })
    fs.writeFileSync(
      path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag'),
      '1.0.0-test'
    )
    fs.mkdirSync(path.join(runtimeDir, 'config'), { recursive: true })
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify({
        expectCityList: ['杭州'],
        expectWorkExpList: ['3-5年'],
        expectSalaryTypeList: [1],
        expectSalaryCalculateWay: 1,
        expectSalaryLow: 20,
        expectSalaryHigh: 40
      })
    )

    const body = await (await api('/api/startup-state')).json()
    expect(body.agreementAccepted).toBe(true)
    expect(body.filters.configured).toBe(true)
    expect(body.filters.cities).toEqual(['杭州'])
    expect(body.filters.experience).toEqual(['3-5年'])
    expect(body.filters.salary).toMatchObject({
      configured: true,
      calculateWay: 1,
      unit: 'K/月',
      low: 20,
      high: 40
    })
  })

  it('写入可用 llm.json 后 llmConfigured 为 true', async () => {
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
    const body = await (await api('/api/startup-state')).json()
    expect(body.llmConfigured).toBe(true)
  })

  it('响应不含 cookie / 简历等凭据内容', async () => {
    fs.mkdirSync(path.join(runtimeDir, 'config'), { recursive: true })
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'resumes.json'),
      JSON.stringify([{ content: `${SENSITIVE_MARKER}_RESUME` }])
    )
    fs.mkdirSync(path.join(runtimeDir, 'storage'), { recursive: true })
    fs.writeFileSync(
      path.join(runtimeDir, 'storage', 'boss-cookies.json'),
      JSON.stringify([{ name: 'sessionid', value: `${SENSITIVE_MARKER}_COOKIE` }])
    )

    const res = await api('/api/startup-state')
    expect(res.status).toBe(200)
    expect(await res.text()).not.toContain(SENSITIVE_MARKER)
  })
})
