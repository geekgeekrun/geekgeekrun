import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  normalizeVersion,
  parseFrontmatter,
  parseSkillFrontmatter,
  readSkillManaged,
  readSkillVersion
} from './version'

describe('parseFrontmatter', () => {
  it('解析 --- 包裹的键值', () => {
    const fields = parseFrontmatter('---\nname: demo\ndescription: 说明\nversion: 1.2.3\n---\n\n# 标题')
    expect(fields).toMatchObject({ name: 'demo', description: '说明', version: '1.2.3' })
  })

  it('没有 frontmatter 时返回空对象', () => {
    expect(parseFrontmatter('# 只有正文')).toEqual({})
  })
})

describe('normalizeVersion', () => {
  it('接受 x.y.z 与预发布后缀', () => {
    expect(normalizeVersion('1.2.3')).toBe('1.2.3')
    expect(normalizeVersion(' 01.02.03 ')).toBe('1.2.3')
    expect(normalizeVersion('1.2.3-beta.1')).toBe('1.2.3')
  })

  it('非法值返回 null', () => {
    expect(normalizeVersion('1.2')).toBeNull()
    expect(normalizeVersion('v1.2.3')).toBeNull()
    expect(normalizeVersion('')).toBeNull()
    expect(normalizeVersion(undefined)).toBeNull()
  })
})

describe('parseSkillFrontmatter', () => {
  it('解析 metadata 嵌套与引号', () => {
    const frontmatter = parseSkillFrontmatter(
      '---\nname: demo\ndescription: 说明\nmetadata:\n  author: example\n  version: "1.2.3"\n---\n'
    )
    expect(frontmatter.fields).toMatchObject({ name: 'demo', description: '说明' })
    expect(frontmatter.metadata).toEqual({ author: 'example', version: '1.2.3' })
  })
})

describe('readSkillVersion', () => {
  it('从 metadata 读 version', () => {
    expect(
      readSkillVersion('---\nname: a\nmetadata:\n  version: "2.0.1"\n---\n')
    ).toBe('2.0.1')
  })

  it('兼容旧的顶层 version', () => {
    expect(readSkillVersion('---\nname: a\nversion: 2.0.1\n---\n')).toBe('2.0.1')
  })

  it('缺失或非法返回 null', () => {
    expect(readSkillVersion('---\nname: a\n---\n')).toBeNull()
    expect(readSkillVersion('---\nname: a\nmetadata:\n  version: next\n---\n')).toBeNull()
  })
})

describe('readSkillManaged', () => {
  it('metadata 标记优先', () => {
    expect(
      readSkillManaged('---\nname: a\nmetadata:\n  geekgeekrun-managed: "true"\n---\n')
    ).toBe(true)
  })

  it('兼容旧的顶层标记', () => {
    expect(readSkillManaged('---\nname: a\ngeekgeekrun-managed: true\n---\n')).toBe(true)
  })

  it('没有标记为 false', () => {
    expect(readSkillManaged('---\nname: a\n---\n')).toBe(false)
  })
})

describe('compareVersions', () => {
  it('按数值比较', () => {
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.9.0', '1.0.0')).toBeLessThan(0)
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareVersions('2.0.0', '1.99.99')).toBeGreaterThan(0)
  })
})
