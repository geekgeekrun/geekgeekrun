import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { reportExitReason, exitWithReason } from './exit-report.mjs'

/**
 * 用真实的本地 HTTP 服务测，不 mock fetch——这里最容易出错的恰恰是超时与错误处理，
 * 而那正是 mock 最容易掩盖的部分。
 */

let server
let received = []
let home
let originalHome
let originalTaskId

function startServer(handler) {
  return new Promise((resolve) => {
    server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function writeLock(port) {
  const runDir = path.join(home, 'run')
  fs.mkdirSync(runDir, { recursive: true })
  fs.writeFileSync(
    path.join(runDir, 'daemon.lock'),
    JSON.stringify({ pid: process.pid, port, token: 'tok', startedAt: Date.now(), version: '0' })
  )
}

beforeEach(() => {
  received = []
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-report-'))
  originalHome = process.env.GEEKGEEKRUN_HOME
  originalTaskId = process.env.GEEKGEEKRUND_TASK_ID
  process.env.GEEKGEEKRUN_HOME = home
  process.env.GEEKGEEKRUND_TASK_ID = 'task-1'
})

afterEach(async () => {
  if (server) {
    await new Promise((r) => server.close(r))
    server = undefined
  }
  process.env.GEEKGEEKRUN_HOME = originalHome
  process.env.GEEKGEEKRUND_TASK_ID = originalTaskId
  fs.rmSync(home, { recursive: true, force: true })
})

describe('上报', () => {
  it('把 code / message / 结构化 detail 发到守护进程，并带上令牌', async () => {
    const port = await startServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        received.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ accepted: true, restartable: false }))
      })
    })
    writeLock(port)

    const ok = await reportExitReason({
      code: 'LOGIN_STATUS_INVALID',
      message: '登录状态无效',
      detail: { step: 'open-chat', jobIndex: 37 }
    })

    expect(ok).toBe(true)
    expect(received).toHaveLength(1)
    expect(received[0].url).toBe('/api/tasks/task-1/exit-report')
    expect(received[0].auth).toBe('Bearer tok')
    expect(received[0].body.code).toBe('LOGIN_STATUS_INVALID')
    expect(received[0].body.detail).toEqual({ step: 'open-chat', jobIndex: 37 })
    expect(typeof received[0].body.at).toBe('number')
  })

  it('没有 taskId 时不发（不是守护进程管的任务）', async () => {
    delete process.env.GEEKGEEKRUND_TASK_ID
    const port = await startServer((_req, res) => {
      received.push('called')
      res.end('{}')
    })
    writeLock(port)
    expect(await reportExitReason({ code: 'X' })).toBe(false)
    expect(received).toHaveLength(0)
  })

  it('锁文件不存在时不发，也不抛错', async () => {
    expect(await reportExitReason({ code: 'X' })).toBe(false)
  })

  it('守护进程返回非 2xx 时返回 false，不抛错', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(404)
      res.end('{}')
    })
    writeLock(port)
    expect(await reportExitReason({ code: 'X' })).toBe(false)
  })

  it('守护进程不可达时返回 false，不抛错', async () => {
    writeLock(59999) // 没人监听
    expect(await reportExitReason({ code: 'X', timeoutMs: 500 })).toBe(false)
  })

  // 这条是设计里最要紧的一条：确认绝不能变成阻塞
  it('守护进程迟迟不应答时按超时返回，不挂死', async () => {
    const port = await startServer(() => {
      // 故意不响应
    })
    writeLock(port)
    const started = Date.now()
    expect(await reportExitReason({ code: 'X', timeoutMs: 400 })).toBe(false)
    expect(Date.now() - started).toBeLessThan(3000)
  })
})

describe('exitWithReason', () => {
  it('先上报再以统一退出码结束：失败为 1', async () => {
    const port = await startServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        received.push(JSON.parse(body))
        res.end(JSON.stringify({ accepted: true, restartable: false }))
      })
    })
    writeLock(port)

    const exit = vi.fn()
    await exitWithReason('LOGIN_STATUS_INVALID', { exit })

    expect(received[0].code).toBe('LOGIN_STATUS_INVALID')
    expect(exit).toHaveBeenCalledWith(1)
  })

  it('成功退出用 0', async () => {
    const exit = vi.fn()
    await exitWithReason('NORMAL', { ok: true, exit })
    expect(exit).toHaveBeenCalledWith(0)
  })

  it('上报失败也照样退出——丢一条原因可接受，进程挂死不可接受', async () => {
    const exit = vi.fn()
    await exitWithReason('X', { exit }) // 没有锁文件
    expect(exit).toHaveBeenCalledWith(1)
  })
})

describe('IPC 通道（纯 CLI 链路）', () => {
  let originalFlag
  let originalSend
  beforeEach(() => {
    originalFlag = process.env.GEEKGEEKRUND_EXIT_REPORT_VIA_IPC
    originalSend = process.send
  })
  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.GEEKGEEKRUND_EXIT_REPORT_VIA_IPC
    } else {
      process.env.GEEKGEEKRUND_EXIT_REPORT_VIA_IPC = originalFlag
    }
    process.send = originalSend
  })

  it('父进程声明后走 IPC，不发 HTTP', async () => {
    const port = await startServer((_req, res) => {
      received.push('http')
      res.end('{}')
    })
    writeLock(port)
    const sent = []
    process.send = (msg) => sent.push(msg)
    process.env.GEEKGEEKRUND_EXIT_REPORT_VIA_IPC = '1'

    expect(await reportExitReason({ code: 'LOGIN_STATUS_INVALID' })).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0].type).toBe('ggr:exit-report')
    expect(sent[0].code).toBe('LOGIN_STATUS_INVALID')
    expect(received).toHaveLength(0)
  })

  // 有 IPC 通道的场景比想象中多（vitest 的 worker 就有）。靠「碰巧有没有通道」
  // 来推断，会让上报悄悄发到一个没人在听的地方 —— 实施中就是这么红的。
  it('未声明时即使有 IPC 通道也照样走 HTTP', async () => {
    const port = await startServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        received.push(JSON.parse(body))
        res.end(JSON.stringify({ accepted: true, restartable: false }))
      })
    })
    writeLock(port)
    const sent = []
    process.send = (msg) => sent.push(msg)
    delete process.env.GEEKGEEKRUND_EXIT_REPORT_VIA_IPC

    expect(await reportExitReason({ code: 'X' })).toBe(true)
    expect(sent).toHaveLength(0)
    expect(received).toHaveLength(1)
  })
})
