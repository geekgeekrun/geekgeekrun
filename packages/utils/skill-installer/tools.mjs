import fs from 'node:fs'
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
  'codebuddy',
  'deepseek-harness',
  'kimi',
  'kimi-code',
  'qwenwork',
  'glm',
  'minimax',
  'doubao',
  'namiwork',
  'autoclaw',
  'cursor'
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
  { id: 'codebuddy', label: 'CodeBuddy', dataDirName: '.codebuddy' },
  { id: 'deepseek-harness', label: 'DeepSeek Harness', dataDirName: '.dsh' },
  { id: 'kimi', label: 'Kimi', dataDirName: '.kimi' },
  { id: 'kimi-code', label: 'Kimi Code', dataDirName: '.kimi-code' },
  { id: 'qwenwork', label: '千问办公', dataDirName: '.qwenworkcn' },
  { id: 'glm', label: 'GLM / ZCode', dataDirName: '.zcode' },
  { id: 'minimax', label: 'MiniMax', dataDirName: '.minimax' },
  { id: 'doubao', label: '豆包工作', dataDirName: '.doubaowork' },
  { id: 'namiwork', label: 'NamiWork', dataDirName: '.namiwork' },
  { id: 'autoclaw', label: 'AutoClaw', dataDirName: '.openclaw-autoclaw' },
  { id: 'cursor', label: 'Cursor', dataDirName: '.cursor' }
])

/**
 * 技能根目录：默认用户主目录；`GEEKGEEKRUN_SKILL_HOME` 用于测试/便携覆盖。
 * 这是唯一允许写入的根，渲染层/调用方不能传任意路径。
 */
export function resolveSkillHome(env = process.env) {
  const override = env.GEEKGEEKRUN_SKILL_HOME?.trim()
  return override ? path.resolve(override) : os.homedir()
}

function resolveKimiDesktopPaths(home) {
  const customHome = path.resolve(home) !== path.resolve(os.homedir())
  const appData =
    process.platform === 'win32' || customHome
      ? process.env.APPDATA && !customHome
        ? process.env.APPDATA
        : path.join(home, 'AppData', 'Roaming')
      : path.join(home, 'Library', 'Application Support')
  const dataDir = path.join(appData, 'kimi-desktop', 'daimon-share', 'daimon')
  return { dataDir, skillDir: path.join(dataDir, 'skills') }
}

function resolveKimiCodePaths(home) {
  const override = process.env.KIMI_CODE_HOME?.trim()
  const dataDir = override ? path.resolve(override) : path.join(home, '.kimi-code')
  return { dataDir, skillDir: path.join(dataDir, 'skills') }
}

function resolveAutoClawPaths(home) {
  const fallback = {
    dataDir: path.join(home, '.openclaw-autoclaw'),
    skillDir: path.join(home, '.openclaw-autoclaw', 'skills')
  }
  if (path.resolve(home) !== path.resolve(os.homedir())) return fallback
  const appData =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
      : path.join(home, 'Library', 'Application Support')
  const roots = [
    path.join(appData, 'AutoClaw-official', 'accounts'),
    path.join(appData, 'AutoClaw', 'accounts'),
    path.join(appData, 'AutoClaw2', 'accounts')
  ]
  const accounts = roots.flatMap((root) => {
    if (!fs.existsSync(root)) return []
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(root, entry.name))
  })
  const candidates = accounts.map((account) => ({
    dataDir: account,
    skillDir: path.join(account, 'runtime', 'zwork-agent', 'skills')
  }))
  return candidates.find((item) => fs.existsSync(item.skillDir)) ?? candidates[0] ?? fallback
}

function resolveDoubaoPaths(home) {
  const override = process.env.DOUBAO_SKILLS_DIR?.trim()
  if (override) {
    const skillDir = path.resolve(override)
    return { dataDir: path.dirname(skillDir), skillDir, configPath: null }
  }
  // 测试/便携场景会传非真实 HOME，此时不要把测试写到真实 %LOCALAPPDATA%
  if (path.resolve(home) !== path.resolve(os.homedir())) {
    const dataDir = path.join(home, '.doubaowork')
    return {
      dataDir,
      skillDir: path.join(dataDir, 'agent_mode', 'workspace', '.user_skills'),
      configPath: null
    }
  }
  const dataDir =
    process.platform === 'win32'
      ? path.join(
          process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
          'DoubaoWork',
          'User Data',
          'Default'
        )
      : path.join(home, 'Library', 'Application Support', 'DoubaoWork', 'Default')
  return {
    dataDir,
    skillDir: path.join(dataDir, '.doubaowork', 'agent_mode', 'workspace', '.user_skills'),
    configPath: null
  }
}

function resolveNamiworkPaths(home) {
  const candidates = [path.join(home, '.namiwork'), path.join(home, '.namwork')]
  const dataDir = candidates.find((dir) => fs.existsSync(dir)) ?? candidates[0]
  // 纳米Work 的托管技能实际落在 engine/.claude/skills，而不是 dataDir/skills
  return {
    dataDir,
    skillDir: path.join(dataDir, 'engine', '.claude', 'skills'),
    configPath: null
  }
}

export function getToolPaths(home, tool) {
  if (tool.id === 'doubao') return resolveDoubaoPaths(home)
  if (tool.id === 'namiwork') return resolveNamiworkPaths(home)
  if (tool.id === 'kimi') return resolveKimiDesktopPaths(home)
  if (tool.id === 'kimi-code') return resolveKimiCodePaths(home)
  if (tool.id === 'autoclaw') return resolveAutoClawPaths(home)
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
