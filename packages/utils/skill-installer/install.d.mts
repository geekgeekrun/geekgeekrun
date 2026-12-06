import type { SkillPlatform, SkillToolId } from './tools.mjs'

export type SkillInstallAction = 'install' | 'upgrade' | 'noop'

export interface SkillInstallProgress {
  phase: 'start' | 'done'
  toolId: SkillToolId
  label: string
  index: number
  total: number
  action: SkillInstallAction
}

export interface SkillInstallResult {
  toolId: SkillToolId
  label: string
  action: SkillInstallAction
  status: 'success' | 'failed'
  previousVersion: string | null
  version: string
  error?: string
  note?: string
}

export interface SkillDeleteResult {
  toolId: SkillToolId
  label: string
  status: 'success' | 'failed'
  error?: string
}

export interface InstallOptions {
  home?: string
  platform?: SkillPlatform
  delayMs?: number
  forceToolIds?: SkillToolId[]
  allowDowngradeIds?: SkillToolId[]
  onProgress?: (progress: SkillInstallProgress) => void
}

export function installSkills(
  toolIds: readonly unknown[],
  options?: InstallOptions
): Promise<SkillInstallResult[]>

export function deleteSkills(
  toolIds: readonly unknown[],
  options?: { home?: string; platform?: SkillPlatform; delayMs?: number }
): Promise<SkillDeleteResult[]>

export function requestSkillInstallCancel(): void
