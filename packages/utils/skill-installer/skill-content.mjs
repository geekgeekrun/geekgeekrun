import { parseSkillFrontmatter } from './version.mjs'

export const MANAGED_MARKER_KEY = 'geekgeekrun-managed'

/**
 * 给写入本地 Skill 目录的内容加上「本程序安装」标记。
 *
 * 标记只存在于用户机器上的副本；公开仓库/商店里的 SKILL.md 保持规范干净。
 * 已有 metadata 块时插入到其中；没有时补一个 metadata 块。幂等。
 */
export function withManagedMarker(content) {
  const frontmatter = parseSkillFrontmatter(content)
  if (frontmatter.metadata[MANAGED_MARKER_KEY] === 'true') {
    return content
  }

  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/)
  if (!match) {
    return content
  }

  const lines = match[1].split(/\r?\n/)
  const metadataIndex = lines.findIndex(
    (line) => line.trim() === 'metadata:' && !/^\s/.test(line)
  )

  if (metadataIndex >= 0) {
    lines.splice(metadataIndex + 1, 0, `  ${MANAGED_MARKER_KEY}: "true"`)
  } else {
    lines.push('metadata:', `  ${MANAGED_MARKER_KEY}: "true"`)
  }

  return content.replace(match[0], `---\n${lines.join('\n')}\n---${match[2]}`)
}
