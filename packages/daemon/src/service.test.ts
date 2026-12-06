import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { DAEMON_APP_VERSION_ENV_KEY } from '@geekgeekrun/protocol/spawn-contract.mjs'
import { bootstrapDaemonService, type DaemonServiceHandle } from './index.js'
import { readLockFile } from './runtime/lock-file.js'
import * as state from './shared/state.js'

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

/** 不显式传 version——用来验证环境变量注入与包版本回退 */
async function bootWithoutVersion(): Promise<DaemonServiceHandle> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-env-'))
  tempDirs.push(dir)
  const handle = await bootstrapDaemonService({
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

describe('CORS：渲染层跨域直连的 preflight', () => {
  const preflight = (h: DaemonServiceHandle, method: string) =>
    api(h, '/api/filter/history/abc', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': method,
        'access-control-request-headers': 'authorization,content-type'
      }
    })

  it.each(['GET', 'POST', 'PUT', 'DELETE'])('preflight 允许 %s', async (method) => {
    const h = await boot()
    const res = await preflight(h, method)
    expect(res.status).toBeLessThan(300)
    const allowed = (res.headers.get('access-control-allow-methods') ?? '')
      .split(',')
      .map((m) => m.trim())
    expect(allowed).toContain(method)
  })

  it('控制器里用到的每个 HTTP 动词都在 preflight 允许列表内', async () => {
    // 源码扫描：新增 @Patch 之类的路由却忘了放行动词，会让该路由在浏览器里永远发不出去，
    // 而守护进程侧的单测（直接 fetch、不走 preflight）完全察觉不到
    const srcDir = path.dirname(fileURLToPath(import.meta.url))
    const used = new Set<string>()
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.controller\.ts$/.test(entry.name)) {
          for (const m of fs.readFileSync(full, 'utf-8').matchAll(/@(Get|Post|Put|Patch|Delete)\(/g)) {
            used.add(m[1].toUpperCase())
          }
        }
      }
    }
    walk(srcDir)
    expect(used.size).toBeGreaterThan(0)

    const h = await boot()
    for (const method of used) {
      const res = await preflight(h, method)
      const allowed = (res.headers.get('access-control-allow-methods') ?? '')
        .split(',')
        .map((m) => m.trim())
      expect(allowed, `${method} 未在 CORS 允许列表中`).toContain(method)
    }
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
    // 建连后服务端会先下发一帧 `session-established`（会话身份，归属声明要用）。
    // 这里要断言的是广播，所以跳过握手帧——用 once('message') 取「第一帧」会与
    // 握手帧抢跑，表现为偶发失败。
    const received = new Promise<string>((resolve) => {
      socket.on('message', (data) => {
        const text = data.toString()
        if (JSON.parse(text)?.type === 'session-established') {
          return
        }
        resolve(text)
      })
    })
    h.broadcast({ type: 'ping' })
    expect(JSON.parse(await received)).toEqual({ type: 'ping' })
    socket.close()
  })
})

describe('空转退出', () => {
  /** 用很短的时间参数把两级宽限期压缩到毫秒级，避免测试等实时的 40 秒 */
  const FAST = { startupGraceMs: 150, idleGraceMs: 150, tickMs: 20 }

  it('无人连接时在宽限期后判定退出，并清理锁文件', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-idle-'))
    tempDirs.push(dir)
    const lockFilePath = path.join(dir, 'run', 'daemon.lock')

    let exitReason: string | null = null
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath,
      idleTimings: FAST,
      onIdleExit: (reason) => {
        exitReason = reason
      }
    })
    started.push(handle)

    await vi.waitFor(() => {
      expect(exitReason).toBe('IDLE')
    })

    // 真实退出路径会 close()，这里替换了 onIdleExit，故手动收尾并断言锁文件被清理
    await handle.close()
    expect(fs.existsSync(lockFilePath)).toBe(false)
  })

  it('有会话在就不退，断开后才退', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-idle2-'))
    tempDirs.push(dir)
    let exitReason: string | null = null
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath: path.join(dir, 'run', 'daemon.lock'),
      idleTimings: FAST,
      onIdleExit: (reason) => {
        exitReason = reason
      }
    })
    started.push(handle)

    const socket = new WebSocket(`ws://127.0.0.1:${handle.port}/events`, {
      headers: { authorization: `Bearer ${handle.token}` }
    })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve())
      socket.once('error', reject)
    })

    // 会话在，怎么等都不退
    await new Promise((r) => setTimeout(r, 500))
    expect(exitReason).toBeNull()
    expect(handle.getCounts().sessions).toBe(1)

    socket.close()
    await vi.waitFor(() => {
      expect(exitReason).toBe('IDLE')
    })
  })

  it('有任务在跑时不退——空转看的是守护进程自管的 worker 表', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-idle3-'))
    tempDirs.push(dir)
    let exitReason: string | null = null
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath: path.join(dir, 'run', 'daemon.lock'),
      idleTimings: FAST,
      onIdleExit: (reason) => {
        exitReason = reason
      }
    })
    started.push(handle)

    // P8 后 worker 表完全由 daemon 自管，直接往 state.workers 塞一个假 worker
    // 让 idle supervisor 看见"有任务在跑"
    state.workers.set('test-worker', { taskId: 'fake-task' } as { taskId: string })

    await new Promise((r) => setTimeout(r, 500))
    expect(exitReason).toBeNull()
    expect(handle.getCounts().tasks).toBe(1)

    state.workers.delete('test-worker')
    await vi.waitFor(() => {
      expect(exitReason).toBe('IDLE')
    })
  })

  it('--keep-alive 下永不空转退出', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-keepalive-'))
    tempDirs.push(dir)
    let exitReason: string | null = null
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath: path.join(dir, 'run', 'daemon.lock'),
      idleTimings: FAST,
      keepAlive: true,
      onIdleExit: (reason) => {
        exitReason = reason
      }
    })
    started.push(handle)

    await new Promise((r) => setTimeout(r, 600))
    expect(exitReason).toBeNull()
    expect(handle.isCountingDownToExit()).toBe(false)
  })
})

describe('心跳：僵尸连接不得骗过空转判定', () => {
  it('不回应 ping 的连接会被判死并从会话中摘除', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-hb-'))
    tempDirs.push(dir)
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath: path.join(dir, 'run', 'daemon.lock'),
      keepAlive: true, // 只验心跳，不让空转退出插手
      heartbeatIntervalMs: 60
    })
    started.push(handle)

    const socket = new WebSocket(`ws://127.0.0.1:${handle.port}/events`, {
      headers: { authorization: `Bearer ${handle.token}` }
    })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve())
      socket.once('error', reject)
    })
    expect(handle.sessionCount()).toBe(1)

    // 掐掉自动 pong：ws 客户端默认会自动回应 ping，这里把它换成不作为，
    // 模拟「对端进程被强杀、网络栈还没来得及发 FIN」的僵尸连接
    socket.pong = () => {}
    ;(socket as unknown as { _receiver: { removeAllListeners: (e: string) => void } })._receiver?.removeAllListeners(
      'ping'
    )

    await vi.waitFor(
      () => {
        expect(handle.sessionCount()).toBe(0)
      },
      { timeout: 3000 }
    )
  })

  it('正常回应 ping 的连接一直算活着', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-hb2-'))
    tempDirs.push(dir)
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath: path.join(dir, 'run', 'daemon.lock'),
      keepAlive: true,
      heartbeatIntervalMs: 60
    })
    started.push(handle)

    const socket = new WebSocket(`ws://127.0.0.1:${handle.port}/events`, {
      headers: { authorization: `Bearer ${handle.token}` }
    })
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve())
      socket.once('error', reject)
    })

    // 跨过好几轮心跳
    await new Promise((r) => setTimeout(r, 400))
    expect(handle.sessionCount()).toBe(1)
    socket.close()
  })
})

describe('退出原因上报端点', () => {
  async function bootWithKnownWorkers(taskIds: Set<string>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-report-'))
    tempDirs.push(dir)
    const handle = await bootstrapDaemonService({
      version: '0.0.0-test',
      lockFilePath: path.join(dir, 'run', 'daemon.lock'),
      keepAlive: true
    })
    started.push(handle)
    // 共享状态是模块级的，用例之间会串。受理端点现在「首次上报为准」，上一个用例留下的
    // 上报会让同一个 taskId 的下一次上报被当成「已有结论」——此前「后写覆盖」恰好掩盖了
    // 这个隔离缺口。每次启动前清干净。
    state.exitReports.clear()
    state.workers.clear()
    // P8 后 exit-report controller 直接读 shared state.workers，测试需手动注入假条目
    // 让它认为这些 taskId 属于当前实例。这是 task-manager.startTask 的副作用替代。
    for (const taskId of taskIds) {
      state.workers.set(`fake-worker-${taskId}`, { taskId } as { taskId: string })
    }
    return { handle }
  }

  const post = (h: DaemonServiceHandle, taskId: string, body: unknown, withToken = true) =>
    fetch(`http://127.0.0.1:${h.port}/api/tasks/${taskId}/exit-report`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(withToken ? { authorization: `Bearer ${h.token}` } : {})
      },
      body: JSON.stringify(body)
    })

  it('接受当前实例管的任务，并回带重启判定', async () => {
    const { handle } = await bootWithKnownWorkers(new Set(['t1']))
    const res = await post(handle, 't1', { code: 'LOGIN_STATUS_INVALID' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ accepted: true, restartable: false })
    // P8 后直接查共享 state.exitReports
    expect(state.exitReports.get('t1')).toMatchObject({ code: 'LOGIN_STATUS_INVALID' })
  })

  it('未登记的原因回带「可重启」', async () => {
    const { handle } = await bootWithKnownWorkers(new Set(['t1']))
    const res = await post(handle, 't1', { code: 'SOMETHING_NEW' })
    expect(await res.json()).toEqual({ accepted: true, restartable: true })
  })

  it('**首次上报为准**：同一任务第二次上报不覆盖，回带的是生效结论的可重启性', async () => {
    const { handle } = await bootWithKnownWorkers(new Set(['t1']))
    await post(handle, 't1', { code: 'LOGIN_STATUS_INVALID' })

    const res = await post(handle, 't1', { code: 'TERMINATED_EXTERNALLY' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ accepted: true, restartable: false })
    expect(state.exitReports.get('t1')).toMatchObject({ code: 'LOGIN_STATUS_INVALID' })
  })

  // 明确拒绝，而不是默默收下一条没人会读的记录
  it('不是当前实例管的任务 → 404', async () => {
    const { handle } = await bootWithKnownWorkers(new Set(['t1']))
    const res = await post(handle, '别人的任务', { code: 'X' })
    expect(res.status).toBe(404)
  })

  it('缺 code → 404', async () => {
    const { handle } = await bootWithKnownWorkers(new Set(['t1']))
    expect((await post(handle, 't1', { message: '只有说明' })).status).toBe(404)
  })

  it('上报同样要过令牌校验', async () => {
    const { handle } = await bootWithKnownWorkers(new Set(['t1']))
    expect((await post(handle, 't1', { code: 'X' }, false)).status).toBe(401)
  })
})

describe('Node 模式环境隔离与版本注入', () => {
  it('启动时清除 ELECTRON_RUN_AS_NODE，子进程继承不到', async () => {
    const previous = process.env.ELECTRON_RUN_AS_NODE
    process.env.ELECTRON_RUN_AS_NODE = '1'
    try {
      await bootWithoutVersion()
      // 守护进程自身已经不需要这个开关
      expect(process.env.ELECTRON_RUN_AS_NODE).toBeUndefined()

      // 派生点都是 `{ ...process.env }`；用真实子进程验证继承结果
      const inherited = await new Promise<string>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          ['-e', 'process.stdout.write(process.env.ELECTRON_RUN_AS_NODE ?? "unset")'],
          { env: { ...process.env } }
        )
        let output = ''
        child.stdout.on('data', (chunk: Buffer) => {
          output += chunk.toString()
        })
        child.once('error', reject)
        child.once('close', () => resolve(output))
      })
      expect(inherited).toBe('unset')
    } finally {
      if (previous === undefined) {
        delete process.env.ELECTRON_RUN_AS_NODE
      } else {
        process.env.ELECTRON_RUN_AS_NODE = previous
      }
    }
  })

  it('注入 GEEKGEEKRUN_APP_VERSION 时锁文件与 /healthz 使用界面版本', async () => {
    const previous = process.env[DAEMON_APP_VERSION_ENV_KEY]
    process.env[DAEMON_APP_VERSION_ENV_KEY] = '9.8.7-injected'
    try {
      const handle = await bootWithoutVersion()
      expect(readLockFile(handle.lockFilePath)!.version).toBe('9.8.7-injected')

      const res = await fetch(`http://127.0.0.1:${handle.port}/healthz`)
      expect(res.status).toBe(200)
      expect(((await res.json()) as { version: string }).version).toBe('9.8.7-injected')
    } finally {
      if (previous === undefined) {
        delete process.env[DAEMON_APP_VERSION_ENV_KEY]
      } else {
        process.env[DAEMON_APP_VERSION_ENV_KEY] = previous
      }
    }
  })

  it('未注入时回退到守护进程包自身的版本号', async () => {
    const previous = process.env[DAEMON_APP_VERSION_ENV_KEY]
    delete process.env[DAEMON_APP_VERSION_ENV_KEY]
    try {
      const handle = await bootWithoutVersion()
      const pkgVersion = (
        createRequire(import.meta.url)('../package.json') as { version: string }
      ).version
      expect(readLockFile(handle.lockFilePath)!.version).toBe(pkgVersion)
    } finally {
      if (previous !== undefined) {
        process.env[DAEMON_APP_VERSION_ENV_KEY] = previous
      }
    }
  })
})
