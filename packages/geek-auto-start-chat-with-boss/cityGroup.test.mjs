import { describe, it, expect } from 'vitest'
import cityGroup from './cityGroup.mjs'

describe('cityGroup 顶层结构', () => {
  it('是成功响应包裹的数据（code=0, message=Success）', () => {
    expect(cityGroup.code).toBe(0)
    expect(cityGroup.message).toBe('Success')
    expect(cityGroup.zpData).toBeTypeOf('object')
  })

  it('zpData 含 cityGroup 与 hotCityList 两个数组', () => {
    expect(Array.isArray(cityGroup.zpData.cityGroup)).toBe(true)
    expect(Array.isArray(cityGroup.zpData.hotCityList)).toBe(true)
    expect(cityGroup.zpData.cityGroup.length).toBeGreaterThan(0)
    expect(cityGroup.zpData.hotCityList.length).toBeGreaterThan(0)
  })
})

describe('cityGroup 分组', () => {
  const groups = cityGroup.zpData.cityGroup

  it('每个分组含 firstChar（单个大写字母）与非空 cityList', () => {
    for (const group of groups) {
      expect(group.firstChar).toMatch(/^[A-Z]$/)
      expect(Array.isArray(group.cityList)).toBe(true)
      expect(group.cityList.length).toBeGreaterThan(0)
    }
  })

  it('firstChar 覆盖拼音首字母且不含 I/O/U/V', () => {
    const chars = groups.map((g) => g.firstChar)
    // 无重复
    expect(new Set(chars).size).toBe(chars.length)
    // 拼音首字母不会出现的字母
    for (const absent of ['I', 'O', 'U', 'V']) {
      expect(chars).not.toContain(absent)
    }
    // 抽查关键分组存在
    for (const present of ['A', 'B', 'C', 'Z']) {
      expect(chars).toContain(present)
    }
  })

  it('每个城市对象含关键字段（code/name）', () => {
    const sample = groups.flatMap((g) => g.cityList)
    expect(sample.length).toBeGreaterThan(100)
    for (const city of sample) {
      expect(typeof city.code).toBe('number')
      expect(typeof city.name).toBe('string')
      expect(city.name.length).toBeGreaterThan(0)
      // 结构模板字段存在（值可能为 null）
      expect(city).toHaveProperty('regionCode')
      expect(city).toHaveProperty('cityCode')
    }
  })

  it('B 组包含北京且其 code 正确', () => {
    const b = groups.find((g) => g.firstChar === 'B')
    const beijing = b.cityList.find((c) => c.name === '北京')
    expect(beijing).toBeDefined()
    expect(beijing.code).toBe(101010100)
  })
})

describe('hotCityList', () => {
  it('每个热门城市含数字 code 与字符串 name', () => {
    for (const city of cityGroup.zpData.hotCityList) {
      expect(typeof city.code).toBe('number')
      expect(typeof city.name).toBe('string')
    }
  })
})
