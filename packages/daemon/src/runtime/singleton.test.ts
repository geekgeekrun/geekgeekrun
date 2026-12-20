import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { acquireSingletonLock, classifyExistingLock } from './singleton.js'
import type { DaemonLockFileContent } from './lock-file.js'

const dirs: string[] = []
function tempLockPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-lock-'))
  dirs.push(dir)
  return path.join(dir, 'run', 'daemon.lock')
}

afterEach(() => {
  while (dirs.length) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true })
  }
})

const LOCK: DaemonLockFileContent = {
  pid: 4242,
  port: 5555,
  token: 't',
  startedAt: 1_000_000,
  version: '0.0.0'
}
const noSleep = async () => {}

describe('已存在的锁意味着什么', () => {
  it('探活成功 → 对方在服务，复用它', async () => {
    const verdict = await classifyExistingLock(LOCK, { probe: () => true })
    expect(verdict).toEqual({ kind: 'alive' })
  })

  it('探活失败且进程已不在 → 陈旧锁', async () => {
    const verdict = await classifyExistingLock(LOCK, {
      probe: () => false,
      isAlive: () => false
    })
    expect(verdict).toEqual({ kind: 'stale', reason: 'process-gone' })
  })

  // 这一格最容易被忽略：天真的实现会认为「进程还在，我不能启动」，
  // 于是在进程号被复用时永久卡死
  it('探活失败、进程号仍在，但那个进程比锁文件年轻 → 判定为进程号复用', async () => {
    const verdict = await classifyExistingLock(LOCK, {
      probe: () => false,
      isAlive: () => true,
      readStartTime: () => LOCK.startedAt + 60_000
    })
    expect(verdict).toEqual({ kind: 'stale', reason: 'pid-reused' })
  })

  it('探活失败、进程号在、启动时刻也对得上 → 不接管，避免两个守护进程', async () => {
    const verdict = await classifyExistingLock(LOCK, {
      probe: () => false,
      isAlive: () => true,
      readStartTime: () => LOCK.startedAt - 100
    })
    expect(verdict).toEqual({ kind: 'unresponsive', pid: LOCK.pid })
  })

  it('读不到启动时刻时保守处理：按仍在运行对待', async () => {
    const verdict = await classifyExistingLock(LOCK, {
      probe: () => false,
      isAlive: () => true,
      readStartTime: () => null
    })
    expect(verdict.kind).toBe('unresponsive')
  })

  it('启动时刻只差几秒（ps 的分辨率只到秒）不算复用', async () => {
    const verdict = await classifyExistingLock(LOCK, {
      probe: () => false,
      isAlive: () => true,
      readStartTime: () => LOCK.startedAt + 1_000
    })
    expect(verdict.kind).toBe('unresponsive')
  })
})

describe('抢锁', () => {
  it('文件不存在时原子创建成功', async () => {
    const lockFilePath = tempLockPath()
    const result = await acquireSingletonLock({ lockFilePath, probe: () => true, sleep: noSleep })
    expect(result.outcome).toBe('acquired')
    expect(fs.existsSync(lockFilePath)).toBe(true)
  })

  it('创建出来的锁文件权限是 0600', async () => {
    const lockFilePath = tempLockPath()
    await acquireSingletonLock({ lockFilePath, probe: () => true, sleep: noSleep })
    if (process.platform === 'win32') return
    expect(fs.statSync(lockFilePath).mode & 0o777).toBe(0o600)
  })

  it('release 之后锁文件消失', async () => {
    const lockFilePath = tempLockPath()
    const result = await acquireSingletonLock({ lockFilePath, probe: () => true, sleep: noSleep })
    if (result.outcome !== 'acquired') throw new Error('应当取得锁')
    result.release()
    expect(fs.existsSync(lockFilePath)).toBe(false)
  })

  it('对方在服务时复用它，并带回其地址与令牌', async () => {
    const lockFilePath = tempLockPath()
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))

    const result = await acquireSingletonLock({ lockFilePath, probe: () => true, sleep: noSleep })
    expect(result).toEqual({ outcome: 'reuse', lock: LOCK })
  })

  it('陈旧锁被清理后接管成功', async () => {
    const lockFilePath = tempLockPath()
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))

    const result = await acquireSingletonLock({
      lockFilePath,
      probe: () => false,
      isAlive: () => false,
      sleep: noSleep
    })
    expect(result.outcome).toBe('acquired')
  })

  it('重试有上限：陈旧锁反复出现时放弃并报错，而不是无限重试', async () => {
    const lockFilePath = tempLockPath()
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))
    // 每次被删掉就立刻再写回去，模拟「反复出现的陈旧锁」
    const sleep = vi.fn(async () => {
      fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))
    })

    const result = await acquireSingletonLock({
      lockFilePath,
      probe: () => false,
      isAlive: () => false,
      maxRetries: 2,
      sleep
    })
    expect(result.outcome).toBe('giveup')
    expect(sleep).toHaveBeenCalledTimes(3)
  })

  it('对方在但不响应时放弃，且理由里点名那个进程号', async () => {
    const lockFilePath = tempLockPath()
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))

    const result = await acquireSingletonLock({
      lockFilePath,
      probe: () => false,
      isAlive: () => true,
      readStartTime: () => LOCK.startedAt - 100,
      sleep: noSleep
    })
    expect(result.outcome).toBe('giveup')
    if (result.outcome !== 'giveup') throw new Error('unreachable')
    expect(result.reason).toContain(String(LOCK.pid))
  })

  it('锁文件内容尚未写完（另一实例刚原子创建）时退避重试而非误判', async () => {
    const lockFilePath = tempLockPath()
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    fs.writeFileSync(lockFilePath, '') // 空内容：创建了但还没落盘

    let round = 0
    const sleep = vi.fn(async () => {
      round += 1
      if (round === 1) {
        // 第二轮时对方已经写完内容且在服务
        fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))
      }
    })
    const result = await acquireSingletonLock({ lockFilePath, probe: () => true, sleep })
    expect(result.outcome).toBe('reuse')
  })

  it('退避默认带随机抖动——多个实例同时发现陈旧锁会一起冲来接管，不退避就是惊群', async () => {
    const lockFilePath = tempLockPath()
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    fs.writeFileSync(lockFilePath, JSON.stringify(LOCK))
    const delays: number[] = []
    await acquireSingletonLock({
      lockFilePath,
      probe: () => false,
      isAlive: () => false,
      sleep: async (ms) => {
        delays.push(ms)
      }
    })
    expect(delays.length).toBeGreaterThan(0)
    expect(delays[0]).toBeGreaterThan(0)
  })
})
