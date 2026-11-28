import { describe, expect, it } from 'vitest'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled-skills'
import { withManagedMarker } from './skill-content'
import {
  normalizeVersion,
  parseFrontmatter,
  readSkillManaged,
  readSkillVersion
} from './version'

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

  it('内容确实是 SKILL.md 正文；源文件不带安装标记，写入时才注入', () => {
    for (const skill of BUNDLED_SKILLS) {
      const frontmatter = parseFrontmatter(skill.content)
      expect(frontmatter.name).toBe(skill.name)
      expect(readSkillVersion(skill.content)).toBe(skill.version)
      // 公开仓库的源文件保持规范干净：没有自定义顶层标记
      expect(readSkillManaged(skill.content)).toBe(false)
      expect(skill.content).toContain('#')

      const installed = withManagedMarker(skill.content)
      expect(readSkillManaged(installed)).toBe(true)
      expect(readSkillVersion(installed)).toBe(skill.version)
    }
  })

  it('withManagedMarker 幂等，且保留已有 metadata', () => {
    const source = '---\nname: demo\nmetadata:\n  author: example\n  version: "1.0.0"\n---\n\n# demo\n'
    const once = withManagedMarker(source)
    expect(once).toContain('author: example')
    expect(once).toContain('version: "1.0.0"')
    expect(withManagedMarker(once)).toBe(once)
  })
})
