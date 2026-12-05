/**
 * 「安装/升级 AI Skill」的跨进程契约。
 *
 * 主进程负责扫描/写文件，渲染层只拿结果展示；工具 id 与状态都在这里定义，
 * 避免两侧各写一份枚举而漂移。
 */

/** 「下载新版应用」入口；与 daemon 自检报告里的 releasePageUrl 保持一致 */
export const SKILL_RELEASE_PAGE_URL =
  'https://github.com/geekgeekrun/geekgeekrun/releases/latest'

export const SKILL_TOOL_IDS = [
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
] as const

export type SkillToolId = (typeof SKILL_TOOL_IDS)[number]

/**
 * `unknown` = 同名 Skill 文件存在，但版本号缺失/不可解析（可能由其它应用创建）。
 * 它可以安装或删除，但执行前需要用户确认。
 */
export type SkillToolStatus =
  | 'installed'
  | 'outdated'
  | 'not-installed'
  | 'unknown'
  | 'appOutdated'

export interface SkillFileState {
  name: string
  exists: boolean
  /** frontmatter 里的 version；缺失或不可解析为 null */
  version: string | null
  /** frontmatter 是否带 `geekgeekrun-managed: "true"`（由本程序写入） */
  managed: boolean
}

export interface ToolSkillState {
  id: SkillToolId
  label: string
  /** 工具的数据目录是否存在（不代表技能已装） */
  toolInstalled: boolean
  skillDir: string
  /** Skill 目录本身是否存在（即使里面没有本产品 Skill） */
  skillDirExists: boolean
  status: SkillToolStatus
  /** 已安装技能的较低版本；没有任何技能时为 null */
  installedVersion: string | null
  skills: SkillFileState[]
}

export interface SkillScanResult {
  bundledVersion: string
  tools: ToolSkillState[]
}

export type SkillInstallAction = 'install' | 'upgrade' | 'noop'

export interface SkillInstallResult {
  toolId: SkillToolId
  label: string
  action: SkillInstallAction
  status: 'success' | 'failed'
  previousVersion: string | null
  version: string
  error?: string
  /** 文件写入成功但仍需用户在工具内操作时的提示（如 ChatGPT 桌面版上传） */
  note?: string
}

export interface SkillDeleteResult {
  toolId: SkillToolId
  label: string
  status: 'success' | 'failed'
  error?: string
}

export interface SkillOpenDirResult {
  ok: boolean
  error?: string
}
