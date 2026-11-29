import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'

/** `/api/config` 端到端：真实 Nest + 真实文件 + 真实 WS 广播 */

let daemon: DaemonServiceHandle
let runtimeDir: string
let prev: string | undefined

beforeAll(async () => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cfg-e2e-'))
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

describe('GET/PUT /api/config', () => {
  it('PUT 后 GET 读回一致', async () => {
    const put = await api('/api/config/llm.json', {
      method: 'PUT',
      body: JSON.stringify({ data: { model: 'deepseek', weight: 100 } })
    })
    expect(put.status).toBe(200)

    const got = await (await api('/api/config/llm.json')).json()
    expect(got.data).toEqual({ model: 'deepseek', weight: 100 })
    expect(got.mtime).toBeGreaterThan(0)
  })

  it('未写过的文件 → data 为 null', async () => {
    const got = await (await api('/api/config/dingtalk.json')).json()
    expect(got).toEqual({ data: null, mtime: 0 })
  })

  it('GET / 列出全部白名单文件', async () => {
    const body = await (await api('/api/config')).json()
    expect(body.files.map((f: { name: string }) => f.name)).toContain('llm.json')
  })

  it('白名单外的名字 → 400', async () => {
    expect((await api('/api/config/secrets.json')).status).toBe(400)
  })

  it('凭据文件不可经本端点读取 → 400', async () => {
    expect((await api('/api/config/boss-cookies.json')).status).toBe(400)
  })

  it('body 缺 data → 400', async () => {
    const res = await api('/api/config/llm.json', { method: 'PUT', body: JSON.stringify({}) })
    expect(res.status).toBe(400)
  })

  it('无令牌 → 401', async () => {
    const res = await fetch(`http://127.0.0.1:${daemon.port}/api/config`)
    expect(res.status).toBe(401)
  })

  it('超过 100KB 的大 body 可以写入（多份简历场景）', async () => {
    const data = {
      resumes: Array.from({ length: 20 }, () => ({ content: 'x'.repeat(8000) }))
    }
    const res = await api('/api/config/resumes.json', {
      method: 'PUT',
      body: JSON.stringify({ data })
    })
    expect(res.status).toBe(200)
    const got = await (await api('/api/config/resumes.json')).json()
    expect(got.data.resumes).toHaveLength(20)
  })

  it('非法 JSON body → 400', async () => {
    const res = await api('/api/config/llm.json', {
      method: 'PUT',
      body: '{"data": '
    })
    expect(res.status).toBe(400)
  })
})

describe('写操作广播 config-updated', () => {
  it('PUT 之后订阅方收到 { type: "config-updated", name, mtime }', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/events`, {
      headers: { authorization: `Bearer ${daemon.token}` }
    })
    await new Promise((r, j) => {
      ws.once('open', r)
      ws.once('error', j)
    })

    const received = new Promise<Record<string, unknown>>((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString())
        // 跳过建连时的会话握手帧
        if (msg?.type === 'config-updated') resolve(msg)
      })
    })

    await api('/api/config/boss.json', {
      method: 'PUT',
      body: JSON.stringify({ data: { expectJob: ['前端'] } })
    })

    const msg = await received
    expect(msg.name).toBe('boss.json')
    expect(msg.mtime).toBeGreaterThan(0)
    ws.close()
  })
})
