import fs from 'node:fs'
import path from 'node:path'
import type {
  SkillDeleteResult,
  SkillInstallAction,
  SkillInstallResult,
  SkillToolId
} from '../../../common/skillInstaller'

/** 仅供主进程测试观察安装推进；渲染层用行内 busy 状态，不再消费进度事件 */
export interface SkillInstallProgress {
  phase: 'start' | 'done'
  toolId: SkillToolId
  label: string
  index: number
  total: number
  action: SkillInstallAction
}
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled-skills'
import { scanTool } from './scan'
import { findSkillTool, getToolPaths, isSkillToolId, resolveSkillHome } from './tools'

export interface InstallOptions {
  home?: string
  onProgress?: (progress: SkillInstallProgress) => void
  /** 工具之间的停顿，仅测试用 */
  delayMs?: number
  /** 「重装」：已安装的工具也强制覆盖写入 */
  forceToolIds?: readonly string[]
}

export interface DeleteOptions {
  home?: string
  delayMs?: number
}

let cancelRequested = false

/** 取消：在工具之间生效，当前工具的文件写入本身是原子操作 */
export function requestSkillInstallCancel(): void {
  cancelRequested = true
}

function writeFileAtomic(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tempPath, content, 'utf8')
  try {
    fs.renameSync(tempPath, filePath)
  } catch {
    // Windows 上极少数情况 rename 不能覆盖已存在文件；退化为替换，失败则如实抛出
    fs.rmSync(filePath, { force: true })
    fs.renameSync(tempPath, filePath)
  }
}

function readTraeConfig(configPath: string): Record<string, unknown> {
  if (!fs.existsSync(configPath)) {
    return {}
  }
  let raw: string
  try {
    raw = fs.readFileSync(configPath, 'utf8')
  } catch (err) {
    throw new Error(`读取 skill-config.json 失败：${(err as Error).message}`)
  }
  try {
    const value = JSON.parse(raw) as unknown
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    throw new Error('skill-config.json 不是合法 JSON，已保留原文件')
  }
}

function managedSkillsOf(config: Record<string, unknown>): Record<string, unknown> {
  return config.managedSkills &&
    typeof config.managedSkills === 'object' &&
    !Array.isArray(config.managedSkills)
    ? (config.managedSkills as Record<string, unknown>)
    : {}
}

/** 合并 Trae 的 skill-config.json：只增/改本产品条目，保留其它技能与字段 */
function mergeTraeSkillConfig(configPath: string, skillNames: string[]): void {
  const config = readTraeConfig(configPath)
  const managed = managedSkillsOf(config)
  for (const name of skillNames) {
    managed[name] = 'user_upload'
  }
  config.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

/** 从 Trae 的 skill-config.json 移除本产品条目，保留其它条目 */
function removeTraeSkillConfig(configPath: string, skillNames: string[]): void {
  if (!fs.existsSync(configPath)) {
    return
  }
  const config = readTraeConfig(configPath)
  const managed = managedSkillsOf(config)
  for (const name of skillNames) {
    delete managed[name]
  }
  config.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

function resolveAction(
  status: ReturnType<typeof scanTool>['status'],
  force: boolean
): SkillInstallAction {
  if (force) {
    return status === 'not-installed' || status === 'unknown' ? 'install' : 'upgrade'
  }
  if (status === 'installed') {
    return 'noop'
  }
  if (status === 'outdated') {
    return 'upgrade'
  }
  // not-installed 与 unknown 都按安装处理；unknown 的确认在渲染层完成
  return 'install'
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * 按选中顺序逐个工具安装/升级。
 *
 * - 失败隔离：单个工具抛错只记录该项，继续下一个；
 * - 本地版本不低于内置版本时跳过写入（noop）；
 * - 停止在当前工具完成后生效，未开始的工具不产生结果。
 */
export async function installSkills(
  toolIds: readonly unknown[],
  options: InstallOptions = {}
): Promise<SkillInstallResult[]> {
  const home = options.home ?? resolveSkillHome()
  const delayMs = options.delayMs ?? 0
  cancelRequested = false

  const ids = Array.from(new Set(toolIds.filter(isSkillToolId))) as SkillToolId[]
  const results: SkillInstallResult[] = []

  for (let index = 0; index < ids.length; index += 1) {
    if (cancelRequested) {
      break
    }
    const toolId = ids[index]
    const tool = findSkillTool(toolId)
    const state = scanTool(home, toolId)
    const force = options.forceToolIds?.includes(toolId) === true
    const action = resolveAction(state.status, force)
    const progressBase = {
      toolId,
      label: tool.label,
      index: index + 1,
      total: ids.length,
      action
    }
    options.onProgress?.({ phase: 'start', ...progressBase })

    try {
      if (action !== 'noop') {
        const paths = getToolPaths(home, tool)
        // 先合并配置：配置损坏时在写 Skill 之前失败，不留半装状态
        if (paths.configPath) {
          mergeTraeSkillConfig(
            paths.configPath,
            BUNDLED_SKILLS.map((skill) => skill.name)
          )
        }
        for (const skill of BUNDLED_SKILLS) {
          writeFileAtomic(path.join(paths.skillDir, skill.name, 'SKILL.md'), skill.content)
        }
      }
      results.push({
        toolId,
        label: tool.label,
        action,
        status: 'success',
        previousVersion: state.installedVersion,
        version: BUNDLED_SKILL_VERSION,
        ...(toolId === 'chatgpt'
          ? { note: '若 ChatGPT 桌面版未识别，请在 Plugins → Skills 中上传/启用' }
          : {})
      })
    } catch (err) {
      results.push({
        toolId,
        label: tool.label,
        action,
        status: 'failed',
        previousVersion: state.installedVersion,
        version: BUNDLED_SKILL_VERSION,
        error: toErrorMessage(err)
      })
    }

    options.onProgress?.({ phase: 'done', ...progressBase })
    if (delayMs > 0 && index < ids.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return results
}

/**
 * 删除选中工具的两个 Skill 目录，并从 Trae 配置移除对应 managedSkills 条目。
 *
 * 与安装一样逐工具失败隔离、可在工具之间取消。
 */
export async function deleteSkills(
  toolIds: readonly unknown[],
  options: DeleteOptions = {}
): Promise<SkillDeleteResult[]> {
  const home = options.home ?? resolveSkillHome()
  const delayMs = options.delayMs ?? 0
  cancelRequested = false

  const ids = Array.from(new Set(toolIds.filter(isSkillToolId))) as SkillToolId[]
  const results: SkillDeleteResult[] = []

  for (let index = 0; index < ids.length; index += 1) {
    if (cancelRequested) {
      break
    }
    const toolId = ids[index]
    const tool = findSkillTool(toolId)
    try {
      const paths = getToolPaths(home, tool)
      // 先改配置：配置损坏时直接失败，Skill 目录保持不动，避免半删状态
      if (paths.configPath) {
        removeTraeSkillConfig(
          paths.configPath,
          BUNDLED_SKILLS.map((skill) => skill.name)
        )
      }
      for (const skill of BUNDLED_SKILLS) {
        fs.rmSync(path.join(paths.skillDir, skill.name), { recursive: true, force: true })
      }
      results.push({ toolId, label: tool.label, status: 'success' })
    } catch (err) {
      results.push({ toolId, label: tool.label, status: 'failed', error: toErrorMessage(err) })
    }
    if (delayMs > 0 && index < ids.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return results
}
