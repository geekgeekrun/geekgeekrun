import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'

/** `/api/schedules` 端到端。另外顺带验证「有定时任务则守护进程不空转退出」。 */

let daemon: DaemonServiceHandle
let home: string
let prev: string | undefined

beforeAll(async () => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sched-e2e-'))
  process.env[RUNTIME_DIR_ENV_KEY] = home
  fs.mkdirSync(path.join(home, 'config'), { recursive: true })
  daemon = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(home, 'run', 'daemon.lock'),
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
  fs.rmSync(home, { recursive: true, force: true })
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

describe('增删改查', () => {
  it('POST 新建 → GET 列表能看到', async () => {
    const created = await api('/api/schedules', {
      method: 'POST',
      body: JSON.stringify({ id: 'nightly', taskName: 'geekAutoStartWithBossMain', intervalMinutes: 720 })
    })
    expect(created.status).toBe(201)

    const body = await (await api('/api/schedules')).json()
    expect(body.schedules.map((s: { id: string }) => s.id)).toContain('nightly')
  })

  it('PUT 就地更新', async () => {
    await api('/api/schedules/nightly', {
      method: 'PUT',
      body: JSON.stringify({ enabled: false })
    })
    const one = await (await api('/api/schedules/nightly')).json()
    expect(one.enabled).toBe(false)
    expect(one.taskName, '未提及的字段不该被抹掉').toBe('geekAutoStartWithBossMain')
  })

  it('缺 id / taskName → 400', async () => {
    expect((await api('/api/schedules', { method: 'POST', body: JSON.stringify({}) })).status).toBe(400)
    expect(
      (await api('/api/schedules', { method: 'POST', body: JSON.stringify({ id: 'x' }) })).status
    ).toBe(400)
  })

  it('intervalMinutes 非正 → 400', async () => {
    const res = await api('/api/schedules', {
      method: 'POST',
      body: JSON.stringify({ id: 'bad', taskName: 't', intervalMinutes: 0 })
    })
    expect(res.status).toBe(400)
  })

  it('查不存在的 id → 404', async () => {
    expect((await api('/api/schedules/nope')).status).toBe(404)
  })

  it('DELETE 之后查不到', async () => {
    await api('/api/schedules/nightly', { method: 'DELETE' })
    expect((await api('/api/schedules/nightly')).status).toBe(404)
  })

  it('无令牌 → 401', async () => {
    expect((await fetch(`http://127.0.0.1:${daemon.port}/api/schedules`)).status).toBe(401)
  })
})

describe('与空转判定的联动', () => {
  it('配了定时任务后，getCounts().schedules > 0（守护进程据此不空转退出）', async () => {
    await api('/api/schedules', {
      method: 'POST',
      body: JSON.stringify({ id: 'keep-alive', taskName: 't', intervalMinutes: 60 })
    })
    expect(daemon.getCounts().schedules).toBeGreaterThan(0)
    await api('/api/schedules/keep-alive', { method: 'DELETE' })
  })
})
