/**
 * Skill 版本与 frontmatter。
 *
 * 版本只需要 x.y.z（允许 `-prerelease` / `+build` 后缀但不参与比较），
 * 不引入 semver 依赖：安装器只需要判断「低于内置版本」。
 */

export interface SkillFrontmatter {
  [key: string]: string
}

export function parseFrontmatter(raw: string): SkillFrontmatter {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) {
    return {}
  }
  const fields: SkillFrontmatter = {}
  for (const line of match[1].split(/\r?\n/)) {
    const index = line.indexOf(':')
    if (index <= 0) {
      continue
    }
    const key = line.slice(0, index).trim()
    const value = line.slice(index + 1).trim()
    if (key) {
      fields[key] = value
    }
  }
  return fields
}

export function normalizeVersion(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const match = value.trim().match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/)
  if (!match) {
    return null
  }
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`
}

export function readSkillVersion(raw: string): string | null {
  return normalizeVersion(parseFrontmatter(raw).version)
}

/** 返回 <0 / 0 / >0；调用方保证参数都来自 normalizeVersion 或默认 0.0.0 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) {
      return diff
    }
  }
  return 0
}
