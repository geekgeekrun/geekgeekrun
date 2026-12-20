export type SkillPlatform = 'win32' | 'darwin' | 'linux'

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
  | 'qwenwork'
  | 'glm'
  | 'minimax'
  | 'doubao'
  | 'namiwork'
  | 'cursor'
  | 'cherry-studio'

export interface SkillTool {
  id: SkillToolId
  label: string
  dataDirName: string
  configFileName?: string
  /** 未声明表示全平台；声明后只在这些平台呈现 */
  platforms?: readonly SkillPlatform[]
}

export interface SkillToolPaths {
  dataDir: string
  skillDir: string
  configPath: string | null
}

export const SKILL_TOOL_IDS: readonly SkillToolId[]
export const SKILL_TOOLS: readonly SkillTool[]
export const SKILL_PLATFORMS: readonly SkillPlatform[]

export function resolveSkillHome(env?: NodeJS.ProcessEnv): string
export function getToolPaths(
  home: string,
  tool: SkillTool,
  platform?: SkillPlatform
): SkillToolPaths
export function isToolSupportedOnPlatform(
  tool: SkillTool,
  platform?: SkillPlatform
): boolean
export function getSupportedSkillTools(platform?: SkillPlatform): readonly SkillTool[]
export function isSkillToolId(value: unknown): value is SkillToolId
export function findSkillTool(id: SkillToolId): SkillTool

