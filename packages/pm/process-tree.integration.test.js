import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

/**
 * 进程树清理的集成验证：起真实守护进程 + 会派生孙子的傀儡任务。
 *
 * 傀儡遵守与真实任务相同的契约：连上守护进程，连接断开即自行退出并带走孙子。
 * 生产侧那一半（attachListenerForKillSelfOnParentExited）由单测与 E2E 覆盖；
 * 这里验证的是**守护进程这一侧**：停止确实带走整棵树、守护进程消失确实让
 * 连接断开。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const daemonPath = path.join(__dirname, 'daemon.js')
// 名字要短：POSIX 的 Unix socket 路径有 ~104 字节上限
const pipeName = `ggr-tree_${randomUUID().slice(0, 8)}`
const ipcSocketPath =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\${pipeName}`
    : path.join(os.tmpdir(), `${pipeName}.sock`)

/**
 * 傀儡任务：连守护进程 → 派生一个孙子 → 把孙子 pid 写到 stdout →
 * 连接断开即杀掉孙子并退出。
 */
const PUPPET_SCRIPT = `
  const net = require('node:net')
  const cp = require('node:child_process')
  const grandchild = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'ignore' })
  process.stdout.write('GRANDCHILD ' + grandchild.pid + '\\n')
  const socket = net.connect(process.env.GGR_TEST_SOCKET)
  const bye = () => { try { grandchild.kill('SIGKILL') } catch {} ; process.exit(0) }
  socket.on('close', bye)
  socket.on('error', bye)
  process.on('SIGTERM', bye)
  setInterval(() => {}, 1e6)
`

let daemon
const puppets = []

const isAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitUntil(predicate, { timeout = 5000, interval = 50 } = {}) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (predicate()) return true
    await sleep(interval)
  }
  return predicate()
}

function send(socket, message) {
  return new Promise((resolve) => {
    const _callbackUuid = randomUUID()
    const onData = (chunk) => {
      for (const line of chunk.toString().split('\n')) {
        if (!line.trim()) continue
        try {
          const msg = JSON.parse(line)
          if (msg._callbackUuid === _callbackUuid) {
            socket.off('data', onData)
            resolve(msg)
          }
        } catch {
          // 不是完整一行，忽略
        }
      }
    }
    socket.on('data', onData)
    socket.write(JSON.stringify({ ...message, _callbackUuid }) + '\n')
  })
}

/** 经守护进程启动一个傀儡，返回它的孙子 pid（从守护进程转发的 stdout 里拿不到，
 *  故傀儡把 pid 写在 stdout，由守护进程打印——这里改为直接读守护进程日志） */
async function startPuppet(socket, workerId) {
  await send(socket, {
    type: 'start-worker',
    workerId,
    command: process.execPath,
    args: ['-e', PUPPET_SCRIPT],
    env: { GGR_TEST_SOCKET: ipcSocketPath }
  })
  const status = await waitForStatus(socket, workerId)
  const grandchildPid = await waitForGrandchildPid(workerId)
  return { pid: status.pid, grandchildPid }
}

async function waitForStatus(socket, workerId) {
  let found
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const res = await send(socket, { type: 'get-status' })
    found = (res.workers ?? []).find((it) => it.workerId === workerId)
    if (found?.pid) return found
    await sleep(50)
  }
  throw new Error(`任务 ${workerId} 未在 5s 内出现在状态里`)
}

// 守护进程会把 worker 的 stdout 打到自己的 stdout，形如：工具进程 <id> 输出: GRANDCHILD <pid>
const daemonOutput = { text: '' }
async function waitForGrandchildPid(workerId) {
  const deadline = Date.now() + 5000
  const pattern = new RegExp(`工具进程 ${workerId} 输出: GRANDCHILD (\\d+)`)
  while (Date.now() < deadline) {
    const matched = daemonOutput.text.match(pattern)
    if (matched) return Number(matched[1])
    await sleep(50)
  }
  throw new Error(`未在 5s 内拿到 ${workerId} 的孙子进程 pid`)
}

beforeAll(async () => {
  daemon = spawn(process.execPath, [daemonPath], {
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, GEEKGEEKRUND_PIPE_NAME: pipeName }
  })
  daemon.stdout.on('data', (d) => {
    daemonOutput.text += d.toString()
  })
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
}, 20000)

afterAll(() => {
  for (const pid of puppets) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // 已经没了
    }
  }
  daemon?.kill('SIGKILL')
})

describe('停止任务连带清理孙子进程', () => {
  it('stop 之后父与孙子都消失', async () => {
    const socket = net.connect(ipcSocketPath)
    await new Promise((r) => socket.once('connect', r))
    const workerId = `tree-${randomUUID().slice(0, 8)}`

    const { pid, grandchildPid } = await startPuppet(socket, workerId)
    puppets.push(pid, grandchildPid)
    expect(isAlive(pid)).toBe(true)
    expect(isAlive(grandchildPid)).toBe(true)

    await send(socket, { type: 'stop-worker', workerId })

    expect(await waitUntil(() => !isAlive(pid), { timeout: 5000 })).toBe(true)
    expect(await waitUntil(() => !isAlive(grandchildPid), { timeout: 5000 })).toBe(true)

    socket.destroy()
  }, 30000)

  it('反复启停多轮，孙子进程不随轮次累积', async () => {
    const socket = net.connect(ipcSocketPath)
    await new Promise((r) => socket.once('connect', r))
    const survivors = []

    for (let round = 0; round < 3; round += 1) {
      const workerId = `tree-round-${round}-${randomUUID().slice(0, 8)}`
      const { pid, grandchildPid } = await startPuppet(socket, workerId)
      puppets.push(pid, grandchildPid)
      await send(socket, { type: 'stop-worker', workerId })
      await waitUntil(() => !isAlive(pid), { timeout: 5000 })
      await waitUntil(() => !isAlive(grandchildPid), { timeout: 5000 })
      survivors.push([pid, grandchildPid].filter(isAlive).length)
    }

    // 每一轮都归零 —— 残留一旦存在就会随轮次单调累积
    expect(survivors).toEqual([0, 0, 0])
    socket.destroy()
  }, 60000)
})

describe('守护进程消失后不留孤儿', () => {
  it('SIGKILL 守护进程后，遵守契约的任务及其孙子一并消失', async () => {
    const socket = net.connect(ipcSocketPath)
    await new Promise((r) => socket.once('connect', r))
    const workerId = `tree-orphan-${randomUUID().slice(0, 8)}`

    const { pid, grandchildPid } = await startPuppet(socket, workerId)
    puppets.push(pid, grandchildPid)
    expect(isAlive(pid)).toBe(true)

    daemon.kill('SIGKILL')
    socket.destroy()

    expect(await waitUntil(() => !isAlive(pid), { timeout: 5000 })).toBe(true)
    expect(await waitUntil(() => !isAlive(grandchildPid), { timeout: 5000 })).toBe(true)
  }, 30000)
})
