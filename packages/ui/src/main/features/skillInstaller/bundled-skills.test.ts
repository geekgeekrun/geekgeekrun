import { describe, expect, it } from 'vitest'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled-skills'
import { parseFrontmatter, normalizeVersion } from './version'

describe('内置 Skill', () => {
  it('两个 Skill 都带合法版本，且版本一致', () => {
    expect(BUNDLED_SKILLS.map((skill) => skill.name).sort()).toEqual([
      'geekgeekrun',
      'geekgeekrun-launch'
    ])
    const versions = BUNDLED_SKILLS.map((skill) => normalizeVersion(skill.version))
    expect(versions.every((version) => version !== null)).toBe(true)
    expect(new Set(versions).size).toBe(1)
    expect(BUNDLED_SKILL_VERSION).toBe(versions[0])
  })

  it('内容确实是 SKILL.md 正文（frontmatter 可解析）', () => {
    for (const skill of BUNDLED_SKILLS) {
      const frontmatter = parseFrontmatter(skill.content)
      expect(frontmatter.name).toBe(skill.name)
      expect(frontmatter.version).toBe(skill.version)
      expect(skill.content).toContain('#')
    }
  })
})
