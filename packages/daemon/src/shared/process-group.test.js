import { describe, it, expect, afterEach } from 'vitest'
import childProcess from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  spawnInOwnGroup,
  readProcessGroupId,
  resolveSafeGroupId,
  killTree,
  stopWithEscalation,
  findProcessesMatching,
  killProcessesMatching
} from './process-group.js'

const { spawn } = childProcess

/**
 * 用真实进程测：这一组的价值全在「孙子进程有没有被带走」，mock 掉就什么都没验证。
 *
 * 傀儡结构：父进程再 fork 一个孙子，两者都只是空转。
 */

const spawned = []

/** 起一个「自己再 fork 一个孙子」的傀儡，返回 { child, grandchildPid } */
async function spawnPuppetWithGrandchild() {
  const script = `
    const cp = require('node:child_process')
    const grandchild = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], {
      stdio: 'ignore'
    })
    process.stdout.write(String(grandchild.pid) + '\\n')
    setInterval(() => {}, 1e6)
  `
  const child = spawnInOwnGroup(process.execPath, ['-e', script], {
    stdio: ['ignore', 'pipe', 'ignore']
  })
  spawned.push(child)
  const grandchildPid = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('傀儡未在 5s 内报出孙子进程 pid')), 5000)
    child.stdout.once('data', (chunk) => {
      clearTimeout(timer)
      resolve(Number(chunk.toString().trim()))
    })
  })
  return { child, grandchildPid }
}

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

afterEach(() => {
  while (spawned.length) {
    const child = spawned.pop()
    try {
      killTree(child, 'SIGKILL')
    } catch {
      // 已经没了
    }
  }
})

describe.skipIf(process.platform === 'win32')('POSIX 进程组', () => {
  it('派生出的任务自成一组（pgid === 自己的 pid），且不是守护进程所在的组', async () => {
    const { child } = await spawnPuppetWithGrandchild()
    const groupId = resolveSafeGroupId(child)
    expect(groupId).toBe(child.pid)
    expect(groupId).not.toBe(readProcessGroupId(process.pid))
  })

  // 这道校验挡的是「建组失败时 kill(-pgid) 变成自杀」——用当前进程冒充一个
  // 「没能建组」的子进程，它的 pgid 与守护进程相同，必须被判为不可用
  it('与守护进程同组时判为不可用，绝不允许组终止', () => {
    // 用当前进程冒充一个「没能建组」的子进程：它的 pgid 与守护进程相同
    const sameGroupFake = { pid: process.pid, exitCode: null }
    expect(resolveSafeGroupId(sameGroupFake)).toBeNull()
  })

  it('未 detached 派生的子进程与守护进程同组，因此判为不可用', async () => {
    const plain = childProcess.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], {
      stdio: 'ignore'
    })
    spawned.push(plain)
    await sleep(200)
    expect(readProcessGroupId(plain.pid)).toBe(readProcessGroupId(process.pid))
    expect(resolveSafeGroupId(plain)).toBeNull()
  })

  it('已退出的进程取不到组 id', async () => {
    const { child } = await spawnPuppetWithGrandchild()
    killTree(child, 'SIGKILL')
    await waitUntil(() => child.exitCode !== null || child.signalCode !== null)
    expect(resolveSafeGroupId(child)).toBeNull()
  })

  it('终止整组会带走孙子进程', async () => {
    const { child, grandchildPid } = await spawnPuppetWithGrandchild()
    expect(isAlive(grandchildPid)).toBe(true)

    expect(killTree(child, 'SIGKILL')).toBe('group')

    expect(await waitUntil(() => !isAlive(grandchildPid), { timeout: 3000 })).toBe(true)
    expect(await waitUntil(() => !isAlive(child.pid), { timeout: 3000 })).toBe(true)
  })
})

describe('killTree 的边界', () => {
  it('对已退出的进程是 noop', async () => {
    const child = spawnInOwnGroup(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 50)'], {
      stdio: 'ignore'
    })
    spawned.push(child)
    await new Promise((resolve) => child.once('exit', resolve))
    expect(killTree(child, 'SIGKILL')).toBe('noop')
  })

  it('对空值是 noop 而不是抛错', () => {
    expect(killTree(null)).toBe('noop')
    expect(killTree(undefined)).toBe('noop')
  })
})

describe('优雅停止 → 超时升级', () => {
  it('乖乖响应 SIGTERM 的任务不会被升级强杀', async () => {
    const { child, grandchildPid } = await spawnPuppetWithGrandchild()
    let escalated = false
    stopWithEscalation(child, { graceMs: 3000, onEscalate: () => (escalated = true) })

    expect(await waitUntil(() => child.exitCode !== null || child.signalCode !== null)).toBe(true)
    await sleep(300)
    expect(escalated).toBe(false)
    // 组一并带走
    expect(await waitUntil(() => !isAlive(grandchildPid), { timeout: 3000 })).toBe(true)
  })

  it.skipIf(process.platform === 'win32')('忽略 SIGTERM 的任务在宽限期后被强杀，孙子进程一并消失', async () => {
    // 这个傀儡把 SIGTERM 吃掉，只有 SIGKILL 能结束它
    // NOTE: Windows 上不存在"忽略 SIGTERM"这个场景——Node.js 的 SIGTERM handler 在
    // Windows 上根本不触发（process.kill(SIGTERM) 直接让进程 exit(1)，不走 handler）。
    // 因此 stopWithEscalation 的升级路径在 Windows 上实际上不会被触发
    // （第一次就直接杀掉了），这里的测试仅验证 POSIX 语义。
    const script = `
      process.on('SIGTERM', () => {})
      const cp = require('node:child_process')
      const grandchild = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], {
        stdio: 'ignore'
      })
      process.stdout.write(String(grandchild.pid) + '\\n')
      setInterval(() => {}, 1e6)
    `
    const child = spawnInOwnGroup(process.execPath, ['-e', script], {
      stdio: ['ignore', 'pipe', 'ignore']
    })
    spawned.push(child)
    const grandchildPid = await new Promise((resolve) => {
      child.stdout.once('data', (chunk) => resolve(Number(chunk.toString().trim())))
    })

    let escalatedPath = null
    stopWithEscalation(child, { graceMs: 500, onEscalate: (p) => (escalatedPath = p) })

    // 宽限期内它还活着 —— 说明确实是「先礼」
    await sleep(200)
    expect(isAlive(child.pid)).toBe(true)

    expect(await waitUntil(() => !isAlive(child.pid), { timeout: 5000 })).toBe(true)
    expect(escalatedPath).toBe(process.platform === 'win32' ? 'tree' : 'group')
    expect(await waitUntil(() => !isAlive(grandchildPid), { timeout: 3000 })).toBe(true)
  })

  it('任务自己先退出时取消升级定时器（避免到点去杀一个已被复用的 pid）', async () => {
    const child = spawnInOwnGroup(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 100)'], {
      stdio: 'ignore'
    })
    spawned.push(child)
    let escalated = false
    const handle = stopWithEscalation(child, { graceMs: 400, onEscalate: () => (escalated = true) })
    expect(typeof handle.cancel).toBe('function')

    await waitUntil(() => child.exitCode !== null || child.signalCode !== null)
    await sleep(600)
    expect(escalated).toBe(false)
  })
})

// ─── marker 兜底（第三道清理）──────────────────────────────────────

describe('按命令行标记定位残骸', () => {
  /**
   * 这道兜底一直是「看起来有、实际捞不到」的状态：它按**命令行**匹配，
   * 而 taskId 此前只以环境变量注入（`ps -o command=` 看不到 env），
   * 全仓只有登录采集把 taskId 拼进了 `--user-data-dir`。
   *
   * 所以这里测的是**机制本身成立**：marker 出现在命令行里时能被找到、
   * 不出现时找不到。至于各个流程有没有把 marker 放进命令行，
   * 那是各自的责任（自动开聊已通过临时 profile 目录名带上）。
   */
  it(
    'marker 出现在命令行里时能被找到',
    async () => {
      const marker = `ggr-test-marker-${randomUUID()}`
      // Windows 上 findProcessesMatching 走 PowerShell/WMI，CI runner 冷启动可能超过 1s；
      // 子进程活够久 + 轮询重试，避免固定 300ms 后一次性快照查不到就误判。
      const child = spawn(process.execPath, ['-e', `/*${marker}*/ setTimeout(()=>{}, 30000)`], {
        stdio: 'ignore'
      })
      spawned.push(child)
      try {
        const found = await waitUntil(() => findProcessesMatching(marker).includes(child.pid), {
          timeout: 15000,
          interval: 300
        })
        expect(found).toBe(true)
      } finally {
        child.kill('SIGKILL')
      }
    },
    30_000
  )

  it('marker 不在任何命令行里时返回空', () => {
    expect(findProcessesMatching(`ggr-absent-${randomUUID()}`)).toEqual([])
  })

  it('拒绝字符集不安全的 marker——它会被拼进 PowerShell 命令串', () => {
    // 长度够但含危险字符：必须一律拒绝，而不是「反正调用方只传 uuid」
    expect(findProcessesMatching('abc; rm -rf /')).toEqual([])
    expect(killProcessesMatching('$(whoami)-xxxxxxxx')).toEqual([])
  })

  it('过短的 marker 不参与匹配（避免误杀）', () => {
    expect(killProcessesMatching('short')).toEqual([])
  })
})
