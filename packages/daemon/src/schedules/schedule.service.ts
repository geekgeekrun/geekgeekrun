import { Inject, Injectable, Logger } from '@nestjs/common'
import {
  readAllSchedules,
  upsertSchedule,
  deleteScheduleById,
  findScheduleById,
  type Schedule
} from '../lifecycle/schedules.js'
import { TaskManagerService } from '../tasks/task-manager.service.js'
import { getDaemonAnalytics } from '../analytics.js'
import { classifyError } from '@geekgeekrun/utils/analytics/error-classify.mjs'

/**
 * 定时任务调度。
 *
 * 此前 `schedules.ts` 只有 `readScheduleCount()` 一个空壳——空转判定需要知道
 * 「有没有配定时任务」，但**没有任何东西真的会去触发它们**。用户写了
 * `schedules.json` 也没人读、没人调。本服务补上那一半。
 *
 * ——语义上刻意做小（见 proposal「调度语义（拍板）」）——
 *  - 固定间隔，不做 cron：cron 表达式对普通用户太复杂，还要引依赖；
 *  - **错过不补跑**：守护进程起来时若 nextRunAt 已过，跳过并顺延。
 *    补跑的语义很难讲清楚（关机三天要补 72 次？），宁可不做；
 *  - 只负责「守护进程在的时候按表调度」。开机自启是另一个变更。
 */

/** 扫描间隔。定时任务的粒度是分钟，60s 足够，再密只是空转。 */
export const SCAN_INTERVAL_MS = 60_000

@Injectable()
export class ScheduleService {
  private readonly logger = new Logger(ScheduleService.name)
  private timer: ReturnType<typeof setInterval> | null = null
  private broadcast: (msg: unknown) => void = () => {}

  constructor(@Inject(TaskManagerService) private readonly tasks: TaskManagerService) {}

  setBroadcast(fn: (msg: unknown) => void): void {
    this.broadcast = fn
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick()
    }, SCAN_INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  list(): Schedule[] {
    return readAllSchedules()
  }

  get(id: string): Schedule | null {
    return findScheduleById(id)
  }

  upsert(id: string, patch: Partial<Schedule>): Schedule {
    const existing = findScheduleById(id)
    const result = upsertSchedule(id, patch)
    const keys = Object.keys(patch).filter((key) => key !== 'nextRunAt' && key !== 'id')
    const action = !existing
      ? 'create'
      : keys.length === 1 && keys[0] === 'enabled'
        ? 'toggle'
        : 'update'
    getDaemonAnalytics().track('schedule_changed', {
      action,
      worker_mode: result.taskName,
      interval_minutes: result.intervalMinutes,
      enabled: result.enabled !== false
    })
    return result
  }

  remove(id: string): boolean {
    const existing = findScheduleById(id)
    const deleted = deleteScheduleById(id)
    if (deleted && existing) {
      getDaemonAnalytics().track('schedule_changed', {
        action: 'delete',
        worker_mode: existing.taskName,
        interval_minutes: existing.intervalMinutes,
        enabled: existing.enabled !== false
      })
    }
    return deleted
  }

  /**
   * 扫一轮。公开是为了让测试能直接驱动，不必等真实定时器。
   *
   * 顺序很重要：**先把 nextRunAt 推到下一个窗口，再去 spawn**。
   * 反过来的话，spawn 慢一点（或抛错）就会让同一条在下一轮再次命中，
   * 变成连续启动——这正是「失败不立即重试」要避免的风暴。
   */
  async tick(now = Date.now()): Promise<void> {
    const due = readAllSchedules().filter(
      (s) => s.enabled && typeof s.nextRunAt === 'number' && s.nextRunAt <= now
    )
    for (const schedule of due) {
      const interval = Math.max(1, schedule.intervalMinutes || 60)
      // 先顺延，再执行
      upsertSchedule(schedule.id, { nextRunAt: now + interval * 60_000 })
      await this.runOne(schedule, now)
    }
  }

  /** 立即触发一条（不改 nextRunAt 之外的调度节奏） */
  async runNow(id: string): Promise<{ ok: boolean; reason?: string }> {
    const schedule = findScheduleById(id)
    if (!schedule) return { ok: false, reason: 'not found' }
    await this.runOne(schedule, Date.now())
    return { ok: true }
  }

  private async runOne(schedule: Schedule, now: number): Promise<void> {
    if (!schedule.taskName) {
      upsertSchedule(schedule.id, { lastError: 'taskName 为空，无法启动' })
      return
    }
    try {
      const result = await this.tasks.startTask({
        workerId: schedule.taskName,
        command: process.execPath,
        args: [`--mode=${schedule.taskName}`],
        // 定时任务不归属任何会话——它得在没有界面的时候也能跑
        owner: `schedule:${schedule.id}`,
        trigger: 'schedule'
      })
      const taskId = typeof result === 'string' ? result : (result as { taskId?: string })?.taskId
      upsertSchedule(schedule.id, {
        lastRunAt: now,
        lastTaskId: taskId,
        lastError: undefined
      })
      this.logger.log(`schedule ${schedule.id} 触发任务 ${schedule.taskName} (task ${taskId})`)
      getDaemonAnalytics().track('schedule_triggered', {
        worker_mode: schedule.taskName,
        interval_minutes: schedule.intervalMinutes,
        ok: true
      })
      this.broadcast({ type: 'schedule-fired', id: schedule.id, taskName: schedule.taskName, taskId })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      // 失败只记录，不立即重试——下一轮扫描自然会再来
      upsertSchedule(schedule.id, { lastRunAt: now, lastError: message })
      this.logger.warn(`schedule ${schedule.id} 启动失败：${message}`)
      getDaemonAnalytics().track('schedule_triggered', {
        worker_mode: schedule.taskName || 'unknown',
        interval_minutes: schedule.intervalMinutes,
        ok: false,
        error_code: classifyError(err)
      })
      this.broadcast({ type: 'schedule-failed', id: schedule.id, error: message })
    }
  }
}
