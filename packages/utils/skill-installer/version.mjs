/**
 * Skill frontmatter 与版本。
 *
 * Agent Skills 规范只认 name/description/license/compatibility/metadata/allowed-tools；
 * 自定义信息放在 `metadata:` 的 string→string 映射里。这里同时兼容旧顶层字段。
 */

function stripQuotes(value) {
  const trimmed = String(value ?? '').trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

export function parseSkillFrontmatter(raw) {
  const fields = {}
  const metadata = {}
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) {
    return { fields, metadata }
  }

  let inMetadata = false
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      continue
    }
    const indented = /^\s/.test(line)
    const index = trimmed.indexOf(':')
    if (index <= 0) {
      continue
    }
    const key = trimmed.slice(0, index).trim()
    const rawValue = trimmed.slice(index + 1).trim()
    const value = stripQuotes(rawValue)

    if (!indented) {
      if (key === 'metadata' && rawValue === '') {
        inMetadata = true
        continue
      }
      inMetadata = false
      if (rawValue !== '') {
        fields[key] = value
      }
    } else if (inMetadata) {
      metadata[key] = value
    }
  }

  return { fields, metadata }
}

export function parseFrontmatter(raw) {
  return parseSkillFrontmatter(raw).fields
}

export function normalizeVersion(value) {
  if (typeof value !== 'string') {
    return null
  }
  const match = stripQuotes(value).match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/)
  if (!match) {
    return null
  }
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`
}

export function readSkillVersion(raw) {
  const frontmatter = parseSkillFrontmatter(raw)
  return normalizeVersion(frontmatter.metadata.version ?? frontmatter.fields.version)
}

export function readSkillManaged(raw) {
  const frontmatter = parseSkillFrontmatter(raw)
  const value = (
    frontmatter.metadata['geekgeekrun-managed'] ??
    frontmatter.fields['geekgeekrun-managed'] ??
    ''
  )
    .trim()
    .toLowerCase()
  return value === 'true'
}

export function compareVersions(a, b) {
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
