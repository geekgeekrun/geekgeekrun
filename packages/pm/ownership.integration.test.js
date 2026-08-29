import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import net from 'node:net'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

/**
 * Session / Task / Owner 模型的集成测试：起真实守护进程，用 JSONL 协议驱动。
 *
 * 与 daemon.test.js 分开成文件是刻意的——那一份是本变更的**回归门**，必须
 * 一字不改地通过；新语义的验证放这里。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const daemonPath = path.join(__dirname, 'daemon.js')
// 名字要短：POSIX 的 Unix socket 路径有 ~104 字节上限，而 macOS 的 os.tmpdir()
// 本身就占掉 50 多字节。用完整 uuid 会越界，表现为 listen EINVAL。
const pipeName = `ggr-own_${randomUUID().slice(0, 8)}`
const ipcSocketPath =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\${pipeName}`
    : path.join(os.tmpdir(), `${pipeName}.sock`)

// 常驻傀儡 worker：什么都不做，直到被杀
const DUMMY_ARGS = ['-e', 'setInterval(() => {}, 100000)']

let daemon

/** 一条连接 = 一个会话。返回可发消息、可关闭的会话句柄。 */
function openSession() {
  const pending = new Map()
  const broadcasts = []
  let buffer = ''
  const socket = net.connect(ipcSocketPath)
  socket.on('data', (chunk) => {
    buffer += chunk.toString()
    let idx
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (!line) continue
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg._callbackUuid && pending.has(msg._callbackUuid)) {
        pending.get(msg._callbackUuid)(msg)
        pending.delete(msg._callbackUuid)
      } else {
        broadcasts.push(msg)
      }
    }
  })
  socket.on('error', () => {})

  const ready = new Promise((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
  })

  const send = (message) =>
    new Promise((resolve) => {
      const _callbackUuid = randomUUID()
      pending.set(_callbackUuid, resolve)
      socket.write(JSON.stringify({ ...message, _callbackUuid }) + '\n')
    })

  return {
    ready,
    send,
    broadcasts,
    close: () => new Promise((resolve) => socket.end(resolve))
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function statusOf(session) {
  return (await session.send({ type: 'get-status' })).workers ?? []
}

async function waitFor(assertion, { timeout = 8000, interval = 100 } = {}) {
  const deadline = Date.now() + timeout
  let lastError
  while (Date.now() < deadline) {
    try {
      await assertion()
      return
    } catch (err) {
      lastError = err
      await sleep(interval)
    }
  }
  throw lastError
}

beforeAll(async () => {
  daemon = spawn(process.execPath, [daemonPath], {
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, GEEKGEEKRUND_PIPE_NAME: pipeName }
  })
  daemon.stdout.on('data', (d) => { if (process.env.GGR_DEBUG_DAEMON) console.log('[daemon out]', d.toString().trim()) })
  daemon.stderr.on('data', (d) => { if (process.env.GGR_DEBUG_DAEMON) console.log('[daemon err]', d.toString().trim()) })
  await new Promise((resolve, reject) => {
    let fd3 = ''
    const timer = setTimeout(() => reject(new Error('守护进程未在 15s 内就绪')), 15000)
    daemon.stdio[3].on('data', (chunk) => {
      fd3 += chunk.toString()
      if (fd3.includes('DAEMON_READY')) {
        clearTimeout(timer)
        resolve()
      }
    })
  })
}, 20000)

afterAll(async () => {
  daemon?.kill('SIGKILL')
})

describe('幂等键去重', () => {
  it('同 singletonKey 重复启动返回既有 taskId，不新起进程', async () => {
    const session = openSession()
    await session.ready
    const workerId = `idempotent-${randomUUID()}`

    const first = await session.send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    expect(first.success).toBe(true)
    expect(typeof first.taskId).toBe('string')

    const before = (await statusOf(session)).find((it) => it.workerId === workerId)
    expect(before).toBeTruthy()

    const second = await session.send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    expect(second.isAlreadyRunning).toBe(true)
    expect(second.taskId).toBe(first.taskId)

    const after = (await statusOf(session)).find((it) => it.workerId === workerId)
    // 同一个进程，没有被重新拉起
    expect(after.pid).toBe(before.pid)

    await session.send({ type: 'stop-worker', workerId })
    await session.close()
  }, 20000)
})

describe('归属回收', () => {
  it('会话断开回收其名下 task，detached 的不受影响', async () => {
    const owned = openSession()
    const observer = openSession()
    await Promise.all([owned.ready, observer.ready])
    await observer.send({ type: 'user-process-register' })

    const ownedWorkerId = `owned-${randomUUID()}`
    const detachedWorkerId = `detached-${randomUUID()}`

    await owned.send({
      type: 'start-worker',
      workerId: ownedWorkerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    await owned.send({
      type: 'start-worker',
      workerId: detachedWorkerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {},
      owner: 'detached'
    })

    const before = (await statusOf(observer)).map((it) => it.workerId)
    expect(before).toContain(ownedWorkerId)
    expect(before).toContain(detachedWorkerId)

    // owner 消失
    await owned.close()

    await waitFor(async () => {
      const ids = (await statusOf(observer)).map((it) => it.workerId)
      expect(ids).not.toContain(ownedWorkerId)
      expect(ids).toContain(detachedWorkerId)
    })

    await observer.send({ type: 'stop-worker', workerId: detachedWorkerId })
    await observer.close()
  })
})

describe('停止意图不误伤同键的新实例', () => {
  it('停止后立刻以同一 workerId 再启动，新实例真的起来了', async () => {
    const session = openSession()
    await session.ready
    const workerId = `restart-${randomUUID()}`

    const first = await session.send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    const firstStatus = (await statusOf(session)).find((it) => it.workerId === workerId)

    await session.send({ type: 'stop-worker', workerId })

    // 不等待，立刻再启动 —— 此前停止意图记在 workerId 上，这一次会被当成抢跑竞态取消
    const second = await session.send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    expect(second.success).toBe(true)
    expect(second.isAlreadyRunning).toBeUndefined()
    expect(second.taskId).toBeTruthy()
    expect(second.taskId).not.toBe(first.taskId)

    await waitFor(async () => {
      const running = (await statusOf(session)).find((it) => it.workerId === workerId)
      expect(running).toBeTruthy()
      expect(running.pid).not.toBe(firstStatus.pid)
    })

    await session.send({ type: 'stop-worker', workerId })
    await session.close()
  }, 20000)
})
