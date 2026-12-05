import os from 'node:os'
import path from 'node:path'

export const SKILL_TOOL_IDS = Object.freeze([
  'trae',
  'trae-cn',
  'qoder',
  'qoder-cn',
  'openclaw',
  'claude',
  'chatgpt',
  'workbuddy',
  'codebuddy'
])

export const SKILL_TOOLS = Object.freeze([
  { id: 'trae', label: 'Trae', dataDirName: '.trae', configFileName: 'skill-config.json' },
  { id: 'trae-cn', label: 'Trae CN', dataDirName: '.trae-cn', configFileName: 'skill-config.json' },
  { id: 'qoder', label: 'Qoder', dataDirName: '.qoder' },
  { id: 'qoder-cn', label: 'Qoder CN', dataDirName: '.qoder-cn' },
  { id: 'openclaw', label: 'OpenClaw', dataDirName: '.openclaw' },
  { id: 'claude', label: 'Claude', dataDirName: '.claude' },
  { id: 'chatgpt', label: 'ChatGPT', dataDirName: '.agents' },
  { id: 'workbuddy', label: 'WorkBuddy', dataDirName: '.workbuddy' },
  { id: 'codebuddy', label: 'CodeBuddy', dataDirName: '.codebuddy' }
])

/**
 * 技能根目录：默认用户主目录；`GEEKGEEKRUN_SKILL_HOME` 用于测试/便携覆盖。
 * 这是唯一允许写入的根，渲染层/调用方不能传任意路径。
 */
export function resolveSkillHome(env = process.env) {
  const override = env.GEEKGEEKRUN_SKILL_HOME?.trim()
  return override ? path.resolve(override) : os.homedir()
}

export function getToolPaths(home, tool) {
  const dataDir = path.join(home, tool.dataDirName)
  return {
    dataDir,
    skillDir: path.join(dataDir, 'skills'),
    configPath: tool.configFileName ? path.join(dataDir, tool.configFileName) : null
  }
}

export function isSkillToolId(value) {
  return typeof value === 'string' && SKILL_TOOL_IDS.includes(value)
}

export function findSkillTool(id) {
  const tool = SKILL_TOOLS.find((item) => item.id === id)
  if (!tool) {
    throw new Error(`unknown skill tool: ${id}`)
  }
  return tool
}
