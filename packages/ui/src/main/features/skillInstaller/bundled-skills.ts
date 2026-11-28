import geekgeekrunRaw from '../../../../../../skills/geekgeekrun/SKILL.md?raw'
import geekgeekrunLaunchRaw from '../../../../../../skills/geekgeekrun-launch/SKILL.md?raw'
import { parseFrontmatter, readSkillVersion } from './version'

export interface BundledSkill {
  name: string
  version: string
  content: string
}

function toBundledSkill(name: string, raw: string): BundledSkill {
  const frontmatter = parseFrontmatter(raw)
  return {
    name: frontmatter.name?.trim() || name,
    // 缺版本时按 0.0.0：单测会拦住忘记写/写错版本的发布
    version: readSkillVersion(raw) ?? '0.0.0',
    content: raw
  }
}

/**
 * 随应用分发的 Skill 内容。
 *
 * 通过 Vite `?raw` 在构建期内联进主进程 bundle：不新增 extraResources、
 * 不修改 electron-builder/NSIS，单一事实来源仍是仓库根目录的 `skills/`。
 */
export const BUNDLED_SKILLS: readonly BundledSkill[] = Object.freeze([
  toBundledSkill('geekgeekrun', geekgeekrunRaw),
  toBundledSkill('geekgeekrun-launch', geekgeekrunLaunchRaw)
])

export const BUNDLED_SKILL_VERSION = BUNDLED_SKILLS[0].version
