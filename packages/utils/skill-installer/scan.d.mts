import type { SkillPlatform, SkillToolId } from './tools.mjs'

export type SkillToolStatus =
  | 'installed'
  | 'outdated'
  | 'not-installed'
  | 'unknown'
  | 'appOutdated'

export interface SkillFileState {
  name: string
  exists: boolean
  version: string | null
  managed: boolean
}

export interface ToolSkillState {
  id: SkillToolId
  label: string
  toolInstalled: boolean
  skillDir: string
  /** Skill 目录本身是否存在（即使里面没有本产品 Skill） */
  skillDirExists: boolean
  status: SkillToolStatus
  installedVersion: string | null
  skills: SkillFileState[]
}

export interface SkillScanResult {
  bundledVersion: string
  tools: ToolSkillState[]
}

export interface ScanOptions {
  home?: string
  platform?: SkillPlatform
}

export function scanSkills(options?: ScanOptions): SkillScanResult
export function scanTool(
  home: string,
  id: SkillToolId,
  platform?: SkillPlatform
): ToolSkillState
