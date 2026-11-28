import os from 'node:os'
import path from 'node:path'
import { SKILL_TOOL_IDS, type SkillToolId } from '../../../common/skillInstaller'

export interface SkillToolDefinition {
  id: SkillToolId
  label: string
  /** 用户主目录下的工具数据目录，用来判断工具是否安装 */
  dataDirName: string
  /** 需要合并 managedSkills 的 Trae 配置文件名（仅 Trae / Trae CN） */
  configFileName?: string
}

/**
 * 七种 Agent 工具的固定路径表。
 *
 * - Trae / Trae CN：用户级 `~/.trae*`（TraeWork CN 实机使用 `.trae-cn`）
 * - Qoder / Qoder CN：官方文档的用户级技能目录
 * - OpenClaw：`~/.openclaw/skills`
 * - Claude：Claude Code 的用户级技能目录
 * - ChatGPT：OpenAI/Codex 的用户级标准目录 `~/.agents/skills`
 */
export const SKILL_TOOLS: readonly SkillToolDefinition[] = Object.freeze([
  { id: 'trae', label: 'Trae', dataDirName: '.trae', configFileName: 'skill-config.json' },
  { id: 'trae-cn', label: 'Trae CN', dataDirName: '.trae-cn', configFileName: 'skill-config.json' },
  { id: 'qoder', label: 'Qoder', dataDirName: '.qoder' },
  { id: 'qoder-cn', label: 'Qoder CN', dataDirName: '.qoder-cn' },
  { id: 'openclaw', label: 'OpenClaw', dataDirName: '.openclaw' },
  { id: 'claude', label: 'Claude', dataDirName: '.claude' },
  { id: 'chatgpt', label: 'ChatGPT', dataDirName: '.agents' }
])

export interface SkillToolPaths {
  dataDir: string
  skillDir: string
  configPath: string | null
}

/**
 * 技能根目录：默认用户主目录；`GEEKGEEKRUN_SKILL_HOME` 用于测试/便携覆盖。
 * 这是唯一允许写入的根，渲染层不能传路径。
 */
export function resolveSkillHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.GEEKGEEKRUN_SKILL_HOME?.trim()
  return override ? path.resolve(override) : os.homedir()
}

export function getToolPaths(home: string, tool: SkillToolDefinition): SkillToolPaths {
  const dataDir = path.join(home, tool.dataDirName)
  return {
    dataDir,
    skillDir: path.join(dataDir, 'skills'),
    configPath: tool.configFileName ? path.join(dataDir, tool.configFileName) : null
  }
}

export function isSkillToolId(value: unknown): value is SkillToolId {
  return typeof value === 'string' && (SKILL_TOOL_IDS as readonly string[]).includes(value)
}

export function findSkillTool(id: SkillToolId): SkillToolDefinition {
  const tool = SKILL_TOOLS.find((item) => item.id === id)
  if (!tool) {
    throw new Error(`unknown skill tool: ${id}`)
  }
  return tool
}
