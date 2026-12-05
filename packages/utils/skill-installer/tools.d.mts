export type SkillToolId =
  | 'trae'
  | 'trae-cn'
  | 'qoder'
  | 'qoder-cn'
  | 'openclaw'
  | 'claude'
  | 'chatgpt'
  | 'workbuddy'
  | 'codebuddy'
  | 'deepseek-harness'
  | 'kimi'
  | 'kimi-code'
  | 'qwenwork'
  | 'glm'
  | 'minimax'
  | 'doubao'
  | 'namiwork'
  | 'autoclaw'
  | 'cursor'

export interface SkillTool {
  id: SkillToolId
  label: string
  dataDirName: string
  configFileName?: string
}

export interface SkillToolPaths {
  dataDir: string
  skillDir: string
  configPath: string | null
}

export const SKILL_TOOL_IDS: readonly SkillToolId[]
export const SKILL_TOOLS: readonly SkillTool[]

export function resolveSkillHome(env?: NodeJS.ProcessEnv): string
export function getToolPaths(home: string, tool: SkillTool): SkillToolPaths
export function isSkillToolId(value: unknown): value is SkillToolId
export function findSkillTool(id: SkillToolId): SkillTool
