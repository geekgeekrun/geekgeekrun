import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { WebSocket } from 'ws'
import { bootstrapDaemonService, type DaemonServiceHandle } from './index.js'
import { readLockFile } from './runtime/lock-file.js'

/**
 * 起真实服务进程内的真实 Nest 应用 + 真实 ws 服务端。
 *
 * 这些用例是本变更「边界真的守住了」的主要证据——回环绑定、令牌、来源校验四条，
 * 都必须有自动化测试，不能只靠代码评审。
 */

const started: DaemonServiceHandle[] = []
const tempDirs: string[] = []

async function boot(): Promise<DaemonServiceHandle> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-test-'))
  tempDirs.push(dir)
  const handle = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(dir, 'run', 'daemon.lock')
  })
  started.push(handle)
  return handle
}

afterEach(async () => {
  while (started.length) {
    await started.pop()!.close()
  }
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

const api = (h: DaemonServiceHandle, p: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${h.port}${p}`, init)

describe('服务发现：锁文件 -> port + token -> /api/*', () => {
  it('启动后可从锁文件拿到足以访问 /api/* 的 port 与 token', async () => {
    const h = await boot()
    const lock = readLockFile(h.lockFilePath)
    expect(lock).not.toBeNull()
    expect(lock!.port).toBe(h.port)
    expect(lock!.pid).toBe(process.pid)
    expect(lock!.version).toBe('0.0.0-test')
    expect(typeof lock!.startedAt).toBe('number')

    const res = await fetch(`http://127.0.0.1:${lock!.port}/api/sessions`, {
      headers: { authorization: `Bearer ${lock!.token}` }
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ count: 0 })
  })

  it('POSIX 下锁文件权限为 0600——它承载令牌，是凭据文件而非配置文件', async () => {
    const h = await boot()
    if (process.platform === 'win32') {
      return
    }
    const mode = fs.statSync(h.lockFilePath).mode & 0o777
    expect(mode).toBe(0o600)
  })

  it('正常关闭后锁文件被删除', async () => {
    const h = await boot()
    const p = h.lockFilePath
    expect(fs.existsSync(p)).toBe(true)
    await h.close()
    expect(fs.existsSync(p)).toBe(false)
  })
})

describe('绑定：仅回环 + 随机端口', () => {
  it('监听地址是 127.0.0.1', async () => {
    const h = await boot()
    const lock = readLockFile(h.lockFilePath)!
    // 能连上回环
    const ok = await fetch(`http://127.0.0.1:${lock.port}/healthz`)
    expect(ok.status).toBe(200)
  })

  it('非回环网卡地址连不上（服务端未在该地址监听）', async () => {
    const h = await boot()
    const external = Object.values(os.networkInterfaces())
      .flat()
      .find((it) => it && it.family === 'IPv4' && !it.internal)
    if (!external) {
      return // 机器上没有外部网卡地址，跳过
    }
    const connected = await new Promise<boolean>((resolve) => {
      const socket = net.connect({ host: external.address, port: h.port })
      const done = (v: boolean) => {
        socket.destroy()
        resolve(v)
      }
      socket.setTimeout(2000, () => done(false))
      socket.once('connect', () => done(true))
      socket.once('error', () => done(false))
    })
    expect(connected).toBe(false)
  })

  it('端口由系统分配：两次启动各自独立，调用方不得依赖固定端口', async () => {
    const a = await boot()
    const b = await boot()
    expect(typeof a.port).toBe('number')
    expect(typeof b.port).toBe('number')
    expect(a.port).not.toBe(b.port)
  })
})

describe('鉴权：令牌与来源', () => {
  it('无 token -> 401，且不执行任何业务逻辑', async () => {
    const h = await boot()
    const res = await api(h, '/api/sessions')
    expect(res.status).toBe(401)
  })

  it('错 token -> 401', async () => {
    const h = await boot()
    const res = await api(h, '/api/sessions', { headers: { authorization: 'Bearer nope' } })
    expect(res.status).toBe(401)
  })

  it('错 Origin -> 403，即使 token 正确', async () => {
    const h = await boot()
    const res = await api(h, '/api/sessions', {
      headers: { authorization: `Bearer ${h.token}`, origin: 'https://evil.example.com' }
    })
    expect(res.status).toBe(403)
  })
})

describe('/healthz：免鉴权但信息最小', () => {
  it('不带 token 返回 200 与存活信息', async () => {
    const h = await boot()
    const res = await api(h, '/healthz')
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body.ok).toBe(true)
    expect(body.pid).toBe(process.pid)
    expect(body.version).toBe('0.0.0-test')
    expect(typeof body.uptimeMs).toBe('number')
  })

  it('响应体不含令牌，也不含任务列表 / 配置一类的用户数据', async () => {
    const h = await boot()
    const raw = await (await api(h, '/healthz')).text()
    expect(raw).not.toContain(h.token)
    // 白名单式断言：字段只允许这四个，新增字段必须显式想清楚
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['ok', 'pid', 'uptimeMs', 'version'])
  })
})

describe('WebSocket 会话', () => {
  const connect = (h: DaemonServiceHandle, headers: Record<string, string>) =>
    new WebSocket(`ws://127.0.0.1:${h.port}/events`, { headers })

  it('握手鉴权失败不建立会话', async () => {
    const h = await boot()
    const socket = connect(h, {})
    const failed = await new Promise<boolean>((resolve) => {
      socket.once('error', () => resolve(true))
      socket.once('open', () => resolve(false))
    })
    expect(failed).toBe(true)
    expect(h.sessionCount()).toBe(0)
  })

  it('Origin 不合法同样拒绝握手', async () => {
    const h = await boot()
    const socket = connect(h, {
      authorization: `Bearer ${h.token}`,
      origin: 'https://evil.example.com'
    })
    const failed = await new Promise<boolean>((resolve) => {
      socket.once('error', () => resolve(true))
      socket.once('open', () => resolve(false))
    })
    expect(failed).toBe(true)
    expect(h.sessionCount()).toBe(0)
  })

  it('连接即注册、断开即注销', async () => {
    const h = await boot()
    const socket = connect(h, { authorization: `Bearer ${h.token}` })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve())
      socket.once('error', reject)
    })
    expect(h.sessionCount()).toBe(1)

    socket.close()
    await vi.waitFor(() => {
      expect(h.sessionCount()).toBe(0)
    })
  })

  it('广播只发给已建立的会话', async () => {
    const h = await boot()
    const socket = connect(h, { authorization: `Bearer ${h.token}` })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve())
      socket.once('error', reject)
    })
    const received = new Promise<string>((resolve) => {
      socket.once('message', (data) => resolve(data.toString()))
    })
    h.broadcast({ type: 'ping' })
    expect(JSON.parse(await received)).toEqual({ type: 'ping' })
    socket.close()
  })
})
