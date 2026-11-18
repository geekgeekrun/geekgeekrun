import { describe, expect, it } from 'vitest'
import { matchesWorkExperience } from './work-exp-filter.mjs'

describe('工作经验匹配', () => {
  it('空期望列表表示不限经验', () => {
    expect(matchesWorkExperience('4天/周 3个月', [])).toBe(true)
    expect(matchesWorkExperience('在校/应届', undefined)).toBe(true)
  })

  it('普通选项按字面精确匹配', () => {
    expect(matchesWorkExperience('3-5年', ['3-5年'])).toBe(true)
    expect(matchesWorkExperience('5-10年', ['3-5年'])).toBe(false)
  })

  it('在校生匹配 x天/周 x个月，不匹配在校/应届', () => {
    expect(matchesWorkExperience('4天/周 3个月', ['在校生'])).toBe(true)
    expect(matchesWorkExperience('5天/周 6个月', ['在校生'])).toBe(true)
    expect(matchesWorkExperience('5天/周3个月', ['在校生'])).toBe(true)
    expect(matchesWorkExperience('在校/应届', ['在校生'])).toBe(false)
  })

  it('应届生匹配在校/应届，不匹配 x天/周 x个月', () => {
    expect(matchesWorkExperience('在校/应届', ['应届生'])).toBe(true)
    expect(matchesWorkExperience('4天/周 3个月', ['应届生'])).toBe(false)
  })

  it('多个期望值时任一命中即可', () => {
    expect(matchesWorkExperience('在校/应届', ['在校生', '应届生'])).toBe(true)
    expect(matchesWorkExperience('4天/周 3个月', ['应届生', '在校生'])).toBe(true)
    expect(matchesWorkExperience('3-5年', ['在校生', '应届生'])).toBe(false)
  })

  it('忽略首尾空白，非法值不命中', () => {
    expect(matchesWorkExperience(' 在校/应届 ', ['应届生'])).toBe(true)
    expect(matchesWorkExperience('3-5年', [' 3-5年 '])).toBe(true)
    expect(matchesWorkExperience('3-5年', [null, 1, ''])).toBe(false)
  })
})
