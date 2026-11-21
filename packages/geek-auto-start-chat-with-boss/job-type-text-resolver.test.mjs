import { describe, expect, it } from 'vitest'
import { resolveJobTypeRegExpFromText } from './job-type-text-resolver.mjs'

function resolve(text, options) {
  return resolveJobTypeRegExpFromText(text, options)
}

function matches(pattern, name) {
  return !!pattern && new RegExp(pattern, 'i').test(name)
}

describe('resolveJobTypeRegExpFromText', () => {
  it('“前端”匹配到前端开发工程师，不误伤数字前端/移动端', () => {
    const result = resolve('帮我找前端工作')
    expect(result.terms).toEqual(['前端'])
    expect(result.names).toContain('前端开发工程师')
    expect(result.names).not.toContain('数字前端设计师')
    expect(result.names).not.toContain('Android')
    expect(matches(result.pattern, '前端开发工程师')).toBe(true)
    expect(matches(result.pattern, '数字前端设计师')).toBe(false)
    expect(matches(result.pattern, 'Android')).toBe(false)
  })

  it('“后端”展开为后端开发下的全部子类型', () => {
    const result = resolve('后端岗位')
    expect(result.names).toEqual(expect.arrayContaining(['Java', 'Golang', 'C/C++']))
    expect(matches(result.pattern, 'Java')).toBe(true)
    expect(matches(result.pattern, 'Golang')).toBe(true)
  })

  it('英文名按单词边界匹配：Java 不会命中 JavaScript', () => {
    const java = resolve('Java 后端')
    expect(java.names).toContain('Java')
    expect(java.names).not.toContain('JavaScript')
    expect(matches(java.pattern, 'Java')).toBe(true)
    expect(matches(java.pattern, 'JavaScript')).toBe(false)

    const js = resolve('JavaScript 前端')
    expect(js.names).toContain('JavaScript')
    expect(matches(js.pattern, 'JavaScript')).toBe(true)
    expect(matches(js.pattern, 'Java')).toBe(false)
  })

  it('支持多个职位类型', () => {
    const result = resolve('Java、Golang 都可以')
    expect(result.names).toEqual(expect.arrayContaining(['Java', 'Golang']))
    expect(matches(result.pattern, 'Java')).toBe(true)
    expect(matches(result.pattern, 'Golang')).toBe(true)
  })

  it('“运营/测试”这类不带“工程师”的短词按前缀/后缀覆盖岗位族', () => {
    const operations = resolve('想找运营工作')
    expect(operations.names).toEqual(expect.arrayContaining(['内容运营', '国内电商运营']))
    expect(matches(operations.pattern, '内容运营')).toBe(true)

    const testing = resolve('测试岗位')
    expect(testing.names).toEqual(expect.arrayContaining(['测试', '自动化测试', '功能测试']))
    expect(matches(testing.pattern, '自动化测试')).toBe(true)
  })

  it('“招聘运营”里的“运营”不算独立方向，HR 落到人力资源族', () => {
    const result = resolve('职位关键词：HR、招聘、招聘运营、人才引进')
    expect(result.terms).not.toContain('运营')
    expect(result.names).not.toContain('运营')
    expect(result.names).not.toContain('用户运营')
    expect(result.names).not.toContain('产品运营')
    expect(result.names).not.toContain('商家运营')
    expect(result.names).toEqual(expect.arrayContaining(['招聘', '人力资源', 'HRBP']))
  })

  it('技术语言后的方向词保留：“Python数据分析”同时保留两个方向', () => {
    const result = resolve('Python数据分析')
    expect(result.terms).toEqual(expect.arrayContaining(['Python', '数据']))
  })

  it('匹配不上时返回空串', () => {
    const result = resolve('帮我找份工作')
    expect(result.pattern).toBe('')
    expect(result.names).toEqual([])
  })

  it('用职位名称正则做提示，挡掉否定语境里的词', () => {
    const withoutHint = resolve('前端，不要 Java')
    expect(withoutHint.names).toEqual(expect.arrayContaining(['Java', '前端开发工程师']))

    const withHint = resolve('前端，不要 Java', { hintText: '前端' })
    expect(withHint.names).toContain('前端开发工程师')
    expect(withHint.names).not.toContain('Java')
  })

  it('可通过 types 传入更新后的枚举树（线上列表优先、本地兜底）', () => {
    const types = [
      {
        code: 9001,
        name: '测试一级',
        subLevelModelList: [{ code: 9002, name: '前端开发工程师' }]
      }
    ]
    const result = resolve('前端', { types })
    expect(result.names).toEqual(['前端开发工程师'])
    expect(matches(result.pattern, '前端开发工程师')).toBe(true)
  })
})
