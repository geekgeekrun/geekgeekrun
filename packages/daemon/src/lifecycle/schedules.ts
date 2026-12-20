import fs from 'node:fs'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 定时任务配置。
 *
 * **本阶段只读不执行**：空转判定需要知道「有没有配置定时任务」，而调度语义
 * （cron 还是固定间隔、错过的窗口补不补、要不要开机自启）是一组独立的产品
 * 决策，与进程生命周期无关。把它们捆进本已风险最高的这个变更里，只会让两件事
 * 都做不好。
 *
 * 因此这里只回答一个布尔量：有没有。文件不存在、读不动、格式不对，一律视为没有
 * ——判定「没有」的后果是守护进程可能提前退出（下次用得着时再拉起即可），
 * 而判定「有」的后果是它永远不退。前者可恢复，后者是本变更要消灭的现状。
 */
export function getScheduleFilePath(): string {
  return path.join(getRuntimeFolderPath(), 'config', 'schedules.json')
}

export function readScheduleCount(filePath = getScheduleFilePath()): number {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown
    if (Array.isArray(parsed)) {
      return parsed.length
    }
    if (parsed && typeof parsed === 'object') {
      const list = (parsed as { schedules?: unknown }).schedules
      return Array.isArray(list) ? list.length : 0
    }
    return 0
  } catch {
    return 0
  }
}

// ─── 完整的 schedule 表读写（schedules-engine） ─────────────────────────────

/**
 * 一条定时任务。
 *
 * `nextRunAt` 是**持久化的**下次触发时刻（毫秒时间戳）——不是从 intervalMinutes
 * 现算的。这样守护进程重启后不会把「刚跑过」的任务再跑一遍：重启只是重新读表，
 * nextRunAt 还在未来就不触发。
 */
export interface Schedule {
  id: string
  /** 要启动的任务名（= workerId / singletonKey） */
  taskName: string
  intervalMinutes: number
  /** 下次触发的毫秒时间戳 */
  nextRunAt: number
  enabled: boolean
  lastRunAt?: number
  lastTaskId?: string
  lastError?: string
}

/** 读全表。文件不存在/损坏一律当空表——与 readScheduleCount 的失败方向一致。 */
export function readAllSchedules(filePath = getScheduleFilePath()): Schedule[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown
    const list = Array.isArray(parsed)
      ? parsed
      : ((parsed as { schedules?: unknown })?.schedules ?? [])
    return Array.isArray(list) ? (list as Schedule[]) : []
  } catch {
    return []
  }
}

/**
 * 原子写入。
 *
 * 与 ConfigService 同理：直接覆写会在「写了一半就崩」时留下半截 JSON，
 * 而这张表一旦坏掉，所有定时任务就此静默失效——最糟的失败方式。
 */
export function writeAllSchedules(list: Schedule[], filePath = getScheduleFilePath()): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8')
  fs.renameSync(tmp, filePath)
}

export function findScheduleById(id: string, filePath = getScheduleFilePath()): Schedule | null {
  return readAllSchedules(filePath).find((it) => it.id === id) ?? null
}

/** 新增或就地合并。返回写入后的那一条。 */
export function upsertSchedule(
  id: string,
  patch: Partial<Schedule>,
  filePath = getScheduleFilePath()
): Schedule {
  const list = readAllSchedules(filePath)
  const idx = list.findIndex((it) => it.id === id)
  const base: Schedule =
    idx >= 0
      ? list[idx]
      : {
          id,
          taskName: '',
          intervalMinutes: 60,
          // 新建时默认「一个间隔之后」再跑，而不是立刻跑——
          // 用户刚点完保存就被启动一个任务是很意外的行为
          nextRunAt: Date.now() + (patch.intervalMinutes ?? 60) * 60_000,
          enabled: true
        }
  const merged: Schedule = { ...base, ...patch, id }
  if (idx >= 0) list[idx] = merged
  else list.push(merged)
  writeAllSchedules(list, filePath)
  return merged
}

/** 删除。返回是否真的删掉了一条。 */
export function deleteScheduleById(id: string, filePath = getScheduleFilePath()): boolean {
  const list = readAllSchedules(filePath)
  const next = list.filter((it) => it.id !== id)
  if (next.length === list.length) return false
  writeAllSchedules(next, filePath)
  return true
}
