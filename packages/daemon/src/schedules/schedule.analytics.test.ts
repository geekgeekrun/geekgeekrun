import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { writeAllSchedules, type Schedule } from '../lifecycle/schedules.js'

const track = vi.hoisted(() => vi.fn())
vi.mock('../analytics.js', () => ({ getDaemonAnalytics: () => ({ track }) }))

import { ScheduleService } from './schedule.service.js'

let home: string
let prev: string | undefined

beforeEach(() => {
  track.mockClear()
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sched-analytics-'))
  process.env[RUNTIME_DIR_ENV_KEY] = home
  fs.mkdirSync(path.join(home, 'config'), { recursive: true })
})

afterEach(() => {
  if (prev === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prev
  fs.rmSync(home, { recursive: true, force: true })
})

describe('ScheduleService 埋点', () => {
  it('创建/切换/删除分别上报 schedule_changed', () => {
    const tasks = { startTask: vi.fn() }
    const svc = new ScheduleService(tasks as never)
    svc.upsert('s1', {
      id: 's1',
      taskName: 'geekAutoStartWithBossMain',
      intervalMinutes: 30,
      nextRunAt: Date.now(),
      enabled: true
    })
    expect(track).toHaveBeenLastCalledWith('schedule_changed', {
      action: 'create',
      worker_mode: 'geekAutoStartWithBossMain',
      interval_minutes: 30,
      enabled: true
    })
    svc.upsert('s1', { enabled: false })
    expect(track).toHaveBeenLastCalledWith(
      'schedule_changed',
      expect.objectContaining({ action: 'toggle', enabled: false })
    )
    svc.upsert('s1', { intervalMinutes: 60 })
    expect(track).toHaveBeenLastCalledWith(
      'schedule_changed',
      expect.objectContaining({ action: 'update', interval_minutes: 60 })
    )
    expect(svc.remove('s1')).toBe(true)
    expect(track).toHaveBeenLastCalledWith(
      'schedule_changed',
      expect.objectContaining({ action: 'delete' })
    )
  })

  it('定时触发成功与失败上报 schedule_triggered', async () => {
    const now = Date.now()
    writeAllSchedules([
      {
        id: 's1',
        taskName: 'geekAutoStartWithBossMain',
        intervalMinutes: 15,
        nextRunAt: now - 1000,
        enabled: true
      }
    ] satisfies Schedule[])
    const startTask = vi.fn(async () => 'task-1')
    const svc = new ScheduleService({ startTask } as never)
    await svc.tick(now)
    expect(track).toHaveBeenCalledWith('schedule_triggered', {
      worker_mode: 'geekAutoStartWithBossMain',
      interval_minutes: 15,
      ok: true
    })
    expect(startTask.mock.calls[0][0]).toEqual(
      expect.objectContaining({ trigger: 'schedule' })
    )

    writeAllSchedules([
      {
        id: 's2',
        taskName: 'geekAutoStartWithBossMain',
        intervalMinutes: 20,
        nextRunAt: now - 1000,
        enabled: true
      }
    ] satisfies Schedule[])
    startTask.mockRejectedValueOnce(new Error('network offline'))
    await svc.tick(now + 1000)
    expect(track).toHaveBeenLastCalledWith(
      'schedule_triggered',
      expect.objectContaining({ ok: false, error_code: 'network', interval_minutes: 20 })
    )
  })
})
