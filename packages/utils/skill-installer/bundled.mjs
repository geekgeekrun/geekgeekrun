import { BUNDLED_SKILL_CONTENTS } from './bundled-content.mjs'
import { parseSkillFrontmatter, readSkillVersion } from './version.mjs'

/**
 * 随应用分发的 Skill 内容。
 *
 * 内容由 `scripts/sync-skill-bundled-content.mjs` 从仓库 `skills/` 生成，
 * 以普通 ESM 字符串随代码打进 bundle；不在运行期按相对路径读文件，
 * 因此 UI 主进程、daemon、MCP 打包后都能拿到同一份内容与版本。
 */
export const BUNDLED_SKILLS = Object.freeze(
  BUNDLED_SKILL_CONTENTS.map(({ name, content }) => {
    const frontmatter = parseSkillFrontmatter(content)
    return {
      name: frontmatter.fields.name?.trim() || name,
      version: readSkillVersion(content) ?? '0.0.0',
      content
    }
  })
)

export const BUNDLED_SKILL_VERSION =
  BUNDLED_SKILLS.find((skill) => skill.name === 'geekgeekrun')?.version ??
  BUNDLED_SKILLS[0]?.version ??
  '0.0.0'
