export interface SkillFrontmatter {
  fields: Record<string, string>
  metadata: Record<string, string>
}

export function parseSkillFrontmatter(raw: string): SkillFrontmatter
export function parseFrontmatter(raw: string): Record<string, string>
export function normalizeVersion(value: unknown): string | null
export function readSkillVersion(raw: string): string | null
export function readSkillManaged(raw: string): boolean
export function compareVersions(a: string, b: string): number
