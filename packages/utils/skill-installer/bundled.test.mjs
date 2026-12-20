import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

describe('随包分发的 Skill 内容', () => {
  it('与仓库 skills/ 下的源文件逐字一致（改完要跑同步脚本）', () => {
    expect(BUNDLED_SKILLS.map((skill) => skill.name).sort()).toEqual(['geekgeekrun'])
    for (const skill of BUNDLED_SKILLS) {
      // 仓库里源文件存 LF；Windows 检出（core.autocrlf=true）会变成 CRLF，
      // 而内嵌内容始终是 LF。比较前归一，避免把平台换行当成内容差异。
      const source = fs
        .readFileSync(path.join(repoRoot, 'skills', skill.name, 'SKILL.md'), 'utf8')
        .replace(/\r\n/g, '\n')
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
