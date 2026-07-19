import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import net from 'node:net'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

/**
 * pm/daemon.js 集成测试（不改产品代码）：
 * 直接以 node 启动真实守护进程（electron require 被 try/catch 兜底，无需 Electron），
 * 用其命名管道 JSONL 协议驱动：ping / start-worker / get-status / stop-worker。
 * worker 用一个常驻的 node 傀儡进程，避免依赖真实业务/BOSS。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const daemonPath = path.join(__dirname, 'daemon.js')
const pipeName = `ggr-pm-test_${randomUUID()}`
const ipcSocketPath =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\${pipeName}`
    : path.join(os.tmpdir(), `${pipeName}.sock`)

// 常驻傀儡 worker：什么都不做，直到被 SIGTERM 杀掉
const DUMMY_ARGS = ['-e', 'setInterval(() => {}, 100000)']

let daemon
let socket
let buffer = ''
const pending = new Map() // _callbackUuid -> resolve
const broadcasts = []

function connectAndRoute() {
  return new Promise((resolve, reject) => {
    socket = net.connect(ipcSocketPath, () => resolve())
    socket.on('error', reject)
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
  })
}

function request(message, timeout = 8000) {
  const _callbackUuid = randomUUID()
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      pending.delete(_callbackUuid)
      reject(new Error(`daemon 未在 ${timeout}ms 内响应 ${message.type}`))
    }, timeout)
    pending.set(_callbackUuid, (msg) => {
      clearTimeout(t)
      resolve(msg)
    })
    socket.write(JSON.stringify({ ...message, _callbackUuid }) + '\n')
  })
}

function waitForBroadcast(predicate, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const existing = broadcasts.find(predicate)
    if (existing) return resolve(existing)
    const iv = setInterval(() => {
      const m = broadcasts.find(predicate)
      if (m) {
        clearInterval(iv)
        clearTimeout(to)
        resolve(m)
      }
    }, 100)
    const to = setTimeout(() => {
      clearInterval(iv)
      reject(new Error(`等待广播超时(${timeout}ms)`))
    }, timeout)
  })
}

beforeAll(async () => {
  daemon = spawn(process.execPath, [daemonPath], {
    // fd3 = ipcWritePipe（DAEMON_READY / DAEMON_FATAL）
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, GEEKGEEKRUND_PIPE_NAME: pipeName }
  })
  // 等 DAEMON_READY（写在 fd3）
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('daemon 未就绪（超时）')), 15000)
    let fd3 = ''
    daemon.stdio[3].on('data', (d) => {
      fd3 += d.toString()
      if (fd3.includes('DAEMON_READY')) {
        clearTimeout(t)
        resolve()
      } else if (fd3.includes('DAEMON_FATAL')) {
        clearTimeout(t)
        reject(new Error('daemon 启动失败: ' + fd3))
      }
    })
    daemon.on('exit', (code) => reject(new Error('daemon 提前退出，code=' + code)))
  })
  await connectAndRoute()
  // 注册为 GUI 客户端，以便接收 worker-exited 等广播
  await request({ type: 'user-process-register' })
}, 30000)

afterAll(async () => {
  try {
    socket?.destroy()
  } catch {
    // ignore
  }
  try {
    daemon?.kill('SIGTERM')
  } catch {
    // ignore
  }
})

describe('pm/daemon 集成', () => {
  it('ping → pong', async () => {
    const res = await request({ type: 'ping' })
    expect(res.success).toBe(true)
    expect(res.message).toBe('pong')
  })

  it('start-worker / get-status / stop-worker 生命周期', async () => {
    const workerId = 'it-worker-1'

    const startRes = await request({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    expect(startRes.success).toBe(true)
    expect(startRes.workerId).toBe(workerId)

    // get-status：能看到该 worker，且有 pid
    const statusRes = await request({ type: 'get-status' })
    const worker = statusRes.workers.find((w) => w.workerId === workerId)
    expect(worker, 'get-status 应列出已启动的 worker').toBeTruthy()
    expect(typeof worker.pid).toBe('number')

    // stop-worker：停止
    const stopRes = await request({ type: 'stop-worker', workerId })
    expect(stopRes.success).toBe(true)

    // get-status：不再列出该 worker
    const afterStop = await request({ type: 'get-status' })
    expect(afterStop.workers.find((w) => w.workerId === workerId)).toBeFalsy()
  }, 20000)

  it('重复 start 同一 workerId 不会重复拉起（幂等）', async () => {
    const workerId = 'it-worker-dup'
    await request({ type: 'start-worker', workerId, command: process.execPath, args: DUMMY_ARGS, env: {} })
    const s1 = await request({ type: 'get-status' })
    const pid1 = s1.workers.find((w) => w.workerId === workerId)?.pid

    // 再次 start：daemon 内部 workers.has(workerId) 命中 → 直接 return（不回响应、也不重复 spawn），
    // 因此这里 fire-and-forget，不 await 响应。
    socket.write(
      JSON.stringify({
        type: 'start-worker',
        workerId,
        command: process.execPath,
        args: DUMMY_ARGS,
        env: {},
        _callbackUuid: randomUUID()
      }) + '\n'
    )
    await new Promise((r) => setTimeout(r, 800))
    const s2 = await request({ type: 'get-status' })
    const pid2 = s2.workers.find((w) => w.workerId === workerId)?.pid

    // 未重复拉起：pid 不变
    expect(pid2).toBe(pid1)

    await request({ type: 'stop-worker', workerId })
  }, 20000)

  it('先 stop 再 start（竞态）：启动被取消且补发 worker-exited', async () => {
    // 复现“点运行后立即点停止”：stop-worker 先于 start-worker 到达。
    // stopWorker 会把 workerId 记入停止列表；随后到达的 start-worker 必须尊重它，
    // 取消启动，并补发 worker-exited（否则主进程 stop 处理器会一直等 worker-exited 而挂起）。
    const workerId = 'it-stop-before-start'
    broadcasts.length = 0

    // 停止一个尚未注册的 worker（此刻没有进程可杀）
    await request({ type: 'stop-worker', workerId })

    // 随后到达的 start-worker 应被取消
    const startRes = await request({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: DUMMY_ARGS,
      env: {}
    })
    expect(startRes.success).toBe(true)

    // 补发 worker-exited（restarting:false），用于解除停止方的等待
    const exited = await waitForBroadcast(
      (m) => m.type === 'worker-exited' && m.workerId === workerId && m.restarting === false,
      5000
    )
    expect(exited.workerId).toBe(workerId)

    // 未真正拉起：状态列表里不存在该 worker
    const st = await request({ type: 'get-status' })
    expect(st.workers.find((w) => w.workerId === workerId)).toBeFalsy()
  }, 20000)

  it('worker 崩溃（非零退出码）后自动重启，stop 后停止重启', async () => {
    const workerId = 'it-crasher'
    broadcasts.length = 0
    // 运行 ~300ms 后以退出码 1 崩溃（非 0 且不在 no-restart 列表 → 触发自动重启）
    const CRASH_ARGS = ['-e', 'setTimeout(() => process.exit(1), 300)']
    await request({
      type: 'start-worker',
      workerId,
      command: process.execPath,
      args: CRASH_ARGS,
      env: {}
    })

    // 第一次崩溃 → worker-exited{restarting:true}
    const first = await waitForBroadcast(
      (m) => m.type === 'worker-exited' && m.workerId === workerId && m.restarting === true,
      10000
    )
    expect(first.restartCount).toBeGreaterThanOrEqual(1)

    // 自动重启后再次崩溃 → restartCount 递增，证明确实重启了（重启延迟 2s + 运行 0.3s）
    const second = await waitForBroadcast(
      (m) =>
        m.type === 'worker-exited' &&
        m.workerId === workerId &&
        m.restarting === true &&
        m.restartCount > first.restartCount,
      10000
    )
    expect(second.restartCount).toBeGreaterThan(first.restartCount)

    // stop → 加入停止列表，取消后续重启
    await request({ type: 'stop-worker', workerId })
    const countAt = () =>
      broadcasts.filter(
        (m) => m.type === 'worker-exited' && m.workerId === workerId && m.restarting === true
      ).length
    await new Promise((r) => setTimeout(r, 3500)) // > 2s 重启延迟，让在途实例/待重启都结算
    const afterStop = countAt()
    await new Promise((r) => setTimeout(r, 2500))
    // 不再产生新的“将重启”广播
    expect(countAt()).toBe(afterStop)
    // 也不再出现在状态列表
    const st = await request({ type: 'get-status' })
    expect(st.workers.find((w) => w.workerId === workerId)).toBeFalsy()
  }, 30000)
})
