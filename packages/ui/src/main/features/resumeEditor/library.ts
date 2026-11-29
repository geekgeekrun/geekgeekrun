import fs from 'node:fs'
import path from 'node:path'
import { configFolderPath } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { writeConfig } from '../config-store'
import {
  MAX_RESUME_ALIAS_LENGTH,
  MAX_RESUME_COUNT,
  normalizeResumeFile,
  pickEnabledResumes,
  removeResumeEntry,
  type ResumeEntry
} from '../../../common/utils/resume'

/**
 * 简历库的文件读写。
 *
 * 这里刻意**不走** `readConfigFile()`：它在 JSON 解析失败时会删除文件，
 * 简历一旦损坏就等于丢数据。读失败只抛错、保留原文件；写统一经
 * `config-store.writeConfig`（守护进程原子写，不可达时退化为直接落盘）。
 */

export const resumeFilePath = path.join(configFolderPath, 'resumes.json')

export class ResumeFileCorruptError extends Error {
  readonly filePath: string

  constructor(filePath: string, cause?: unknown) {
    super(`简历文件无法解析：${filePath}`)
    this.name = 'ResumeFileCorruptError'
    this.filePath = filePath
    if (cause) this.cause = cause
  }
}

/** 读取并归一化简历库；文件不存在返回空数组，损坏时抛错且不动原文件 */
export function readResumeFileSafe(filePath: string = resumeFilePath): ResumeEntry[] {
  let raw: string
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return []
    throw err
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new ResumeFileCorruptError(filePath, err)
  }
  if (!Array.isArray(parsed)) {
    throw new ResumeFileCorruptError(filePath)
  }
  return normalizeResumeFile(parsed)
}

/** 写回归一化后的条目；超过上限时拒绝，避免把半份库写进磁盘 */
export async function writeResumeEntries(entries: ResumeEntry[]): Promise<ResumeEntry[]> {
  const normalized = normalizeResumeFile(entries)
  if (normalized.length > MAX_RESUME_COUNT) {
    throw new Error('TOO_MANY_RESUMES')
  }
  await writeConfig('resumes.json', normalized)
  return normalized
}

/** 保存单条：按 id 替换磁盘条目，找不到则追加；其他条目原样保留 */
export async function saveEntry(
  entry: ResumeEntry,
  filePath: string = resumeFilePath
): Promise<ResumeEntry[]> {
  const current = readResumeFileSafe(filePath)
  const index = current.findIndex((item) => item.id === entry.id)
  const next = index >= 0 ? current.map((item, i) => (i === index ? entry : item)) : [...current, entry]
  return writeResumeEntries(next)
}

/** 保存全部（「保存所有内容」）：整份草稿集合一次写入 */
export async function saveAll(entries: ResumeEntry[]): Promise<ResumeEntry[]> {
  return writeResumeEntries(entries)
}

/**
 * 切换「是否参与 AI 匹配筛选与已读不回生成」：立即写盘（库级设置）。
 */
export async function setResumeEnabled(
  id: string,
  enabled: boolean,
  filePath: string = resumeFilePath
): Promise<ResumeEntry[]> {
  const current = readResumeFileSafe(filePath)
  const index = current.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('RESUME_NOT_FOUND')
  const next = current.map((entry, itemIndex) =>
    itemIndex === index ? { ...entry, enabled: enabled === true } : entry
  )
  return writeResumeEntries(next)
}

/**
 * 重命名已保存简历：立即写盘（别名不属于草稿）。
 *
 * 只改磁盘条目的别名与 name 镜像，不动内容；编辑器里该条目的内容草稿仍然保留。
 */
export async function renameResume(
  id: string,
  alias: string,
  filePath: string = resumeFilePath
): Promise<ResumeEntry[]> {
  const trimmedAlias = typeof alias === 'string' ? alias.trim() : ''
  if (!trimmedAlias) throw new Error('EMPTY_ALIAS')
  if (trimmedAlias.length > MAX_RESUME_ALIAS_LENGTH) throw new Error('ALIAS_TOO_LONG')
  const current = readResumeFileSafe(filePath)
  const index = current.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('RESUME_NOT_FOUND')
  const next = current.map((entry, itemIndex) =>
    itemIndex === index
      ? { ...entry, alias: trimmedAlias, name: trimmedAlias, updatedAt: Date.now() }
      : entry
  )
  return writeResumeEntries(next)
}

/** 删除：读磁盘、删除后写回 */
export async function deleteResume(
  id: string,
  filePath: string = resumeFilePath
): Promise<ResumeEntry[]> {
  return writeResumeEntries(removeResumeEntry(readResumeFileSafe(filePath), id))
}

/** 首份简历：维护窗口默认选中、旧 fetch 通道使用 */
export function readFirstResume(filePath: string = resumeFilePath): ResumeEntry | null {
  return readResumeFileSafe(filePath)[0] ?? null
}

export function readEnabledResumes(filePath: string = resumeFilePath): ResumeEntry[] {
  return pickEnabledResumes(readResumeFileSafe(filePath))
}
