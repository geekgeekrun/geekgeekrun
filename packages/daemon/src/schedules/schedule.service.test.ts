import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { ScheduleService } from './schedule.service.js'
import { readAllSchedules, writeAllSchedules, type Schedule } from '../lifecycle/schedules.js'

/**
 * 定时调度。
 *
 * 几条容易写错、且错了不会立刻被发现的性质：
 *  - **先顺延 nextRunAt 再 spawn**：反过来的话，spawn 慢一点就会在下一轮再次命中，
 *    变成连续启动；
 *  - **守护进程重启不重跑**：nextRunAt 是持久化的，不是从 interval 现算的；
 *  - **错过不补跑**：关机三天回来只跑一次，不是补 72 次；
 *  - **spawn 失败不立即重试**：只记 lastError，等下一轮。
 */

let home: string
let prev: string | undefined
let svc: ScheduleService
let startTask: ReturnType<typeof vi.fn>

function seed(list: Partial<Schedule>[]): void {
  writeAllSchedules(
    list.map((s, i) => ({
      id: s.id ?? `s${i}`,
      taskName: s.taskName ?? 'geekAutoStartWithBossMain',
      intervalMinutes: s.intervalMinutes ?? 60,
      nextRunAt: s.nextRunAt ?? Date.now() + 3_600_000,
      enabled: s.enabled ?? true,
      ...s
    })) as Schedule[]
  )
}

beforeEach(() => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sched-'))
  process.env[RUNTIME_DIR_ENV_KEY] = home
  fs.mkdirSync(path.join(home, 'config'), { recursive: true })
  startTask = vi.fn(async () => 'task-123')
  svc = new ScheduleService({ startTask } as never)
})

afterEach(() => {
  svc.stop()
  if (prev === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prev
  fs.rmSync(home, { recursive: true, force: true })
})

describe('触发判定', () => {
  it('nextRunAt 已到 → 触发', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000 }])
    await svc.tick(now)
    expect(startTask).toHaveBeenCalledOnce()
    expect(startTask.mock.calls[0][0]).toMatchObject({
      workerId: 'geekAutoStartWithBossMain',
      owner: 'schedule:a'
    })
  })

  it('nextRunAt 未到 → 不触发', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now + 60_000 }])
    await svc.tick(now)
    expect(startTask).not.toHaveBeenCalled()
  })

  it('enabled=false → 跳过', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000, enabled: false }])
    await svc.tick(now)
    expect(startTask).not.toHaveBeenCalled()
  })

  it('定时任务归属 schedule:<id>，不随任何会话消亡', async () => {
    const now = Date.now()
    seed([{ id: 'nightly', nextRunAt: now - 1 }])
    await svc.tick(now)
    expect(startTask.mock.calls[0][0].owner).toBe('schedule:nightly')
  })
})

describe('nextRunAt 的推进', () => {
  it('触发后顺延一个间隔', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000, intervalMinutes: 30 }])
    await svc.tick(now)
    expect(readAllSchedules()[0].nextRunAt).toBe(now + 30 * 60_000)
  })

  it('**先顺延再 spawn**——spawn 期间读表已看到新的 nextRunAt', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000, intervalMinutes: 10 }])
    let seenDuringSpawn = -1
    startTask.mockImplementation(async () => {
      seenDuringSpawn = readAllSchedules()[0].nextRunAt
      return 'task-x'
    })
    await svc.tick(now)
    expect(seenDuringSpawn, 'spawn 时 nextRunAt 必须已经推到下一个窗口').toBe(now + 10 * 60_000)
  })

  it('同一轮不会重复触发同一条', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000 }])
    await svc.tick(now)
    await svc.tick(now)
    expect(startTask).toHaveBeenCalledOnce()
  })

  it('错过很久也只跑一次，不补跑', async () => {
    const now = Date.now()
    // nextRunAt 在 3 天前，间隔 1 小时——补跑的话会是 72 次
    seed([{ id: 'a', nextRunAt: now - 3 * 24 * 3600_000, intervalMinutes: 60 }])
    await svc.tick(now)
    expect(startTask).toHaveBeenCalledOnce()
    expect(readAllSchedules()[0].nextRunAt).toBe(now + 3600_000)
  })

  it('守护进程重启（重新读表）不会重跑刚跑过的', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000, intervalMinutes: 60 }])
    await svc.tick(now)
    startTask.mockClear()

    // 模拟重启：新建服务实例，读同一份表
    const svc2 = new ScheduleService({ startTask } as never)
    await svc2.tick(now + 1000)
    expect(startTask, 'nextRunAt 已在未来，重启后不该再触发').not.toHaveBeenCalled()
  })
})

describe('失败处置', () => {
  it('spawn 失败只记 lastError，不立即重试', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1000, intervalMinutes: 15 }])
    startTask.mockRejectedValue(new Error('boom'))

    await svc.tick(now)
    const after = readAllSchedules()[0]
    expect(after.lastError).toMatch(/boom/)
    expect(after.nextRunAt, '仍然顺延——失败不等于立刻再来一次').toBe(now + 15 * 60_000)
    expect(startTask).toHaveBeenCalledOnce()
  })

  it('taskName 为空 → 记错误，不调 startTask', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1, taskName: '' }])
    await svc.tick(now)
    expect(startTask).not.toHaveBeenCalled()
    expect(readAllSchedules()[0].lastError).toMatch(/taskName/)
  })

  it('成功后清掉上一次的 lastError', async () => {
    const now = Date.now()
    seed([{ id: 'a', nextRunAt: now - 1, lastError: '上次失败了' }])
    await svc.tick(now)
    expect(readAllSchedules()[0].lastError).toBeUndefined()
    expect(readAllSchedules()[0].lastTaskId).toBe('task-123')
  })
})

describe('增删改', () => {
  it('新建默认一个间隔之后才跑，而不是立刻', () => {
    const before = Date.now()
    const s = svc.upsert('new', { taskName: 't', intervalMinutes: 30 })
    expect(s.nextRunAt).toBeGreaterThanOrEqual(before + 30 * 60_000 - 50)
  })

  it('upsert 就地合并，不丢字段', () => {
    svc.upsert('a', { taskName: 't', intervalMinutes: 30 })
    svc.upsert('a', { enabled: false })
    const s = svc.get('a')!
    expect(s.taskName).toBe('t')
    expect(s.intervalMinutes).toBe(30)
    expect(s.enabled).toBe(false)
  })

  it('删除返回是否真的删掉了', () => {
    svc.upsert('a', { taskName: 't' })
    expect(svc.remove('a')).toBe(true)
    expect(svc.remove('a')).toBe(false)
  })
})
