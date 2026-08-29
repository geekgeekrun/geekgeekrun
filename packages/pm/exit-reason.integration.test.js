import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import net from 'node:net'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

/**
 * 退出原因驱动重启判定的集成验证：真实守护进程 + 傀儡任务。
 *
 * 这里覆盖的是**不需要 HTTP 上报**的那几条——未上报的崩溃、旧数字码兼容路径、
 * 以及用户主动停止。「任务经 HTTP 上报原因」那条需要两扇门在同一个进程里，
 * 只有真实应用满足（守护进程的 HTTP 服务由 LAUNCH_DAEMON 拉起），故交给 E2E
 * 与手工验收；判定逻辑本身由 exit-reason-resolver.test.js 的 18 条覆盖。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const daemonPath = path.join(__dirname, 'daemon.js')
// 名字要短：POSIX 的 Unix socket 路径有 ~104 字节上限
const pipeName = `ggr-reason_${randomUUID().slice(0, 6)}`
const ipcSocketPath =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\${pipeName}`
    : path.join(os.tmpdir(), `${pipeName}.sock`)

let daemon
let socket
let buffer = ''
const pending = new Map()
const broadcasts = []

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function send(message) {
  return new Promise((resolve) => {
    const _callbackUuid = randomUUID()
    pending.set(_callbackUuid, resolve)
    socket.write(JSON.stringify({ ...message, _callbackUuid }) + '\n')
  })
}

async function statusOf(workerId) {
  const res = await send({ type: 'get-status' })
  return (res.workers ?? []).find((it) => it.workerId === workerId)
}

async function waitFor(assertion, { timeout = 12_000, interval = 100 } = {}) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    try {
      await assertion()
      return
    } catch (err) {
      last = err
      await sleep(interval)
    }
  }
  throw last
}

/** 立刻以指定退出码结束的傀儡 */
const exitingPuppet = (code) => ['-e', `setTimeout(() => process.exit(${code}), 200)`]
/** 吃掉 SIGTERM、只有 SIGKILL 能结束的常驻傀儡 */
const stubbornPuppet = ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1e6)"]

beforeAll(async () => {
  daemon = spawn(process.execPath, [daemonPath], {
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, GEEKGEEKRUND_PIPE_NAME: pipeName }
  })
  daemon.stdout.on('data', () => {})
  daemon.stderr.on('data', () => {})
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

  socket = net.connect(ipcSocketPath)
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
  })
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
  await send({ type: 'user-process-register' })
}, 25000)

afterAll(() => {
  socket?.destroy()
  daemon?.kill('SIGKILL')
})

const exitedBroadcastsOf = (workerId) =>
  broadcasts.filter((it) => it.type === 'worker-exited' && it.workerId === workerId)

describe('未上报即退出', () => {
  it('以非零码退出且不上报 → 合成 UNREPORTED_CRASH 并重启', async () => {
    const workerId = `crash-${randomUUID().slice(0, 6)}`
    await send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: exitingPuppet(1),
      env: {}
    })

    await waitFor(() => {
      const exited = exitedBroadcastsOf(workerId)
      expect(exited.length).toBeGreaterThan(0)
      expect(exited[0].reason.code).toBe('UNREPORTED_CRASH')
      expect(exited[0].reason.source).toBe('synthesized')
      expect(exited[0].restarting).toBe(true)
    })
    // 退出码进了上下文，便于事后追查
    expect(exitedBroadcastsOf(workerId)[0].reason.detail).toEqual({ exitCode: 1 })

    await send({ type: 'stop-worker', workerId })
  }, 30000)
})

describe('兼容路径：旧数字退出码', () => {
  it('以 82 退出且不上报 → 反查为 LOGIN_STATUS_INVALID 且不重启', async () => {
    const workerId = `legacy-${randomUUID().slice(0, 6)}`
    await send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: exitingPuppet(82),
      env: {}
    })

    await waitFor(() => {
      const exited = exitedBroadcastsOf(workerId)
      expect(exited.length).toBeGreaterThan(0)
      expect(exited[0].reason.code).toBe('LOGIN_STATUS_INVALID')
      expect(exited[0].reason.source).toBe('legacy-exit-code')
      expect(exited[0].restarting).toBe(false)
    })

    // 等过重启延迟，确认确实没有再起来
    await sleep(3000)
    expect(await statusOf(workerId)).toBeUndefined()
  }, 30000)
})

describe('用户主动停止（本变更最要紧的一条）', () => {
  // 被强杀的任务根本没机会上报。若让上报或退出码来决定，它会落到「未上报崩溃」
  // （可重启），表现为「点了停止，任务却自己又起来了」。
  it('停止一个吃掉 SIGTERM、最终被强杀的任务 → 记为 USER_STOPPED 且不重启', async () => {
    const workerId = `stopped-${randomUUID().slice(0, 6)}`
    await send({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: stubbornPuppet,
      env: {}
    })
    await waitFor(async () => {
      expect(await statusOf(workerId)).toBeTruthy()
    })

    await send({ type: 'stop-worker', workerId })

    // 8 秒宽限期后会被整组强杀
    await waitFor(
      () => {
        const exited = exitedBroadcastsOf(workerId)
        expect(exited.length).toBeGreaterThan(0)
        expect(exited[0].reason.code).toBe('USER_STOPPED')
        expect(exited[0].restarting).toBe(false)
      },
      { timeout: 20_000 }
    )

    await sleep(3000)
    expect(await statusOf(workerId)).toBeUndefined()
  }, 40000)
})
