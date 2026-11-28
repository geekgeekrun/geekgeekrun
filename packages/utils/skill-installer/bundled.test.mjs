import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

describe('随包分发的 Skill 内容', () => {
  it('与仓库 skills/ 下的源文件逐字一致（改完要跑同步脚本）', () => {
    expect(BUNDLED_SKILLS.map((skill) => skill.name).sort()).toEqual([
      'geekgeekrun',
      'geekgeekrun-launch'
    ])
    for (const skill of BUNDLED_SKILLS) {
      const source = fs.readFileSync(
        path.join(repoRoot, 'skills', skill.name, 'SKILL.md'),
        'utf8'
      )
      expect(skill.content).toBe(source)
    }
  })

  it('版本取 geekgeekrun 的 metadata.version', () => {
    const source = fs.readFileSync(
      path.join(repoRoot, 'skills', 'geekgeekrun', 'SKILL.md'),
      'utf8'
    )
    expect(source).toContain(`version: "${BUNDLED_SKILL_VERSION}"`)
  })
})
