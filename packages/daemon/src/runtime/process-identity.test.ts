import { describe, it, expect } from 'vitest'
import childProcess from 'node:child_process'
import { isProcessAlive, readProcessStartTime } from './process-identity.js'

/**
 * 进程身份核验。此前**零覆盖**——而它是单例仲裁能不能识别「进程号被复用」的依据，
 * 判错的后果是守护进程永久认为「已经有实例在跑」，再也起不来。
 *
 * 用真实进程测：这一组的价值全在「对真实 pid 的判断准不准」，mock 掉就什么都没验证。
 */

describe('isProcessAlive', () => {
  it('当前进程必然活着', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
  })

  it('已退出的进程判为不存在', async () => {
    const child = childProcess.spawn(process.execPath, ['-e', ''], { stdio: 'ignore' })
    await new Promise((r) => child.once('exit', r))
    expect(isProcessAlive(child.pid!)).toBe(false)
  })

  it('不存在的进程号判为不存在', () => {
    // 极大的 pid，不可能被占用
    expect(isProcessAlive(0x7ffffffe)).toBe(false)
  })

  it('pid 1 存在（POSIX 上是 init/launchd）——覆盖 EPERM 那条分支', () => {
    if (process.platform === 'win32') return
    // 非 root 时 kill(1, 0) 抛 EPERM，实现应据此判定「存在」
    expect(isProcessAlive(1)).toBe(true)
  })
})

describe('readProcessStartTime', () => {
  it('当前进程能读到启动时刻，且不晚于现在', () => {
    const t = readProcessStartTime(process.pid)
    expect(t).not.toBeNull()
    expect(t!).toBeLessThanOrEqual(Date.now() + 1000)
  })

  it('当前进程的启动时刻与 process.uptime() 大致吻合（容差 1 分钟）', () => {
    const t = readProcessStartTime(process.pid)
    const expected = Date.now() - process.uptime() * 1000
    expect(Math.abs(t! - expected)).toBeLessThan(60_000)
  })

  it('刚启动的子进程比本进程启动得晚 —— 这正是识别 pid 复用的依据', async () => {
    const child = childProcess.spawn(process.execPath, ['-e', 'setTimeout(()=>{},3000)'], {
      stdio: 'ignore'
    })
    try {
      await new Promise((r) => setTimeout(r, 200))
      const childStart = readProcessStartTime(child.pid!)
      const selfStart = readProcessStartTime(process.pid)
      expect(childStart).not.toBeNull()
      expect(childStart!).toBeGreaterThanOrEqual(selfStart! - 1000)
    } finally {
      child.kill('SIGKILL')
    }
  }, 20_000)

  it('不存在的进程号返回 null', () => {
    expect(readProcessStartTime(0x7ffffffe)).toBeNull()
  })
})
