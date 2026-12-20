import type { SkillPlatform, SkillToolId } from './tools.mjs'

export type EnsureSkillStatus =
  | 'upToDate'
  | 'updated'
  | 'appOutdated'
  | 'unmanaged'
  | 'notInstalled'
  | 'failed'

export interface EnsureSkillResult {
  toolId: SkillToolId
  label: string
  installedVersion: string | null
  status: EnsureSkillStatus
  to?: string
  error?: string
}

export interface EnsureSkillsReport {
  appVersion: string | null
  bundledVersion: string
  latestRelease: unknown
  releasePageUrl: string
  results: EnsureSkillResult[]
}

export interface EnsureSkillsOptions {
  home?: string
  platform?: SkillPlatform
  appVersion?: string | null
  latestRelease?: unknown
  downgradeToolIds?: SkillToolId[]
}

export const SKILL_RELEASE_PAGE_URL: string
export function ensureSkills(options?: EnsureSkillsOptions): Promise<EnsureSkillsReport>
