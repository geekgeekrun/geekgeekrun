import fs from 'node:fs'
import path from 'node:path'
import type {
  SkillInstallAction,
  SkillInstallProgress,
  SkillInstallResult,
  SkillToolId
} from '../../../common/skillInstaller'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled-skills'
import { scanTool } from './scan'
import { findSkillTool, getToolPaths, isSkillToolId, resolveSkillHome } from './tools'

export interface InstallOptions {
  home?: string
  onProgress?: (progress: SkillInstallProgress) => void
  /** 工具之间的停顿，便于界面展示进度；测试传 0 */
  delayMs?: number
}

/**
 * 停顿时间：显式参数 > 测试/演示用的环境变量 > 默认 150ms。
 * `GEEKGEEKRUN_SKILL_INSTALL_DELAY_MS` 只用于 E2E 放慢安装、验证「停止」。
 */
function resolveDelayMs(options: InstallOptions): number {
  if (typeof options.delayMs === 'number') {
    return options.delayMs
  }
  const fromEnv = Number(process.env.GEEKGEEKRUN_SKILL_INSTALL_DELAY_MS)
  return Number.isFinite(fromEnv) && fromEnv >= 0 ? fromEnv : 150
}

let cancelRequested = false

/** 停止：在工具之间生效，当前工具的文件写入本身是原子操作 */
export function requestSkillInstallCancel(): void {
  cancelRequested = true
}

function writeFileAtomic(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tempPath, content, 'utf8')
  try {
    fs.renameSync(tempPath, filePath)
  } catch (err) {
    // Windows 上极少数情况 rename 不能覆盖已存在文件；退化为替换，失败则如实抛出
    fs.rmSync(filePath, { force: true })
    fs.renameSync(tempPath, filePath)
    void err
  }
}

/**
 * 合并 Trae 的 skill-config.json。
 *
 * 只增/改 managedSkills 里本产品的两个条目，保留用户其它技能与字段；
 * 文件损坏时不覆盖，抛错让该工具失败。
 */
function mergeTraeSkillConfig(configPath: string, skillNames: string[]): void {
  let parsed: Record<string, unknown> = {}
  if (fs.existsSync(configPath)) {
    let raw: string
    try {
      raw = fs.readFileSync(configPath, 'utf8')
    } catch (err) {
      throw new Error(`读取 skill-config.json 失败：${(err as Error).message}`)
    }
    try {
      const value = JSON.parse(raw) as unknown
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        parsed = value as Record<string, unknown>
      }
    } catch {
      throw new Error('skill-config.json 不是合法 JSON，已保留原文件')
    }
  }

  const managed =
    parsed.managedSkills &&
    typeof parsed.managedSkills === 'object' &&
    !Array.isArray(parsed.managedSkills)
      ? (parsed.managedSkills as Record<string, unknown>)
      : {}
  for (const name of skillNames) {
    managed[name] = 'user_upload'
  }
  parsed.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(parsed, null, 2)}\n`)
}

function resolveAction(status: ReturnType<typeof scanTool>['status']): SkillInstallAction {
  if (status === 'not-installed') {
    return 'install'
  }
  if (status === 'outdated') {
    return 'upgrade'
  }
  return 'noop'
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
  const delayMs = resolveDelayMs(options)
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
    const action = resolveAction(state.status)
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
        for (const skill of BUNDLED_SKILLS) {
          writeFileAtomic(path.join(paths.skillDir, skill.name, 'SKILL.md'), skill.content)
        }
        if (paths.configPath) {
          mergeTraeSkillConfig(
            paths.configPath,
            BUNDLED_SKILLS.map((skill) => skill.name)
          )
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
        error: err instanceof Error ? err.message : String(err)
      })
    }

    options.onProgress?.({ phase: 'done', ...progressBase })
    if (delayMs > 0 && index < ids.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return results
}
