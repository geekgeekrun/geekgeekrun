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
