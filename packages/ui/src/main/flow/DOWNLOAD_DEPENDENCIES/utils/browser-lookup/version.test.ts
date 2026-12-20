import { describe, expect, it } from 'vitest'
import { compareVersions, isVersionAtLeast, parseVersion } from './version'

describe('parseVersion', () => {
  it('解析点分数字', () => {
    expect(parseVersion('144.0.7559.133')).toEqual([144, 0, 7559, 133])
  })

  it('忽略尾部文本', () => {
    expect(parseVersion('144.0.7559.133 (Official Build)')).toEqual([144, 0, 7559, 133])
  })

  it('空值、非数字与 null 返回 null', () => {
    expect(parseVersion('')).toBeNull()
    expect(parseVersion('   ')).toBeNull()
    expect(parseVersion('v144.0')).toBeNull()
    expect(parseVersion(null)).toBeNull()
    expect(parseVersion(undefined)).toBeNull()
  })
})

describe('compareVersions', () => {
  it('相同版本相等', () => {
    expect(compareVersions('144.0.7559.133', '144.0.7559.133')).toBe(0)
  })

  it('更高版本返回 1', () => {
    expect(compareVersions('145.0.0.0', '144.0.7559.133')).toBe(1)
    expect(compareVersions('144.0.7559.134', '144.0.7559.133')).toBe(1)
  })

  it('更低版本返回 -1', () => {
    expect(compareVersions('143.0.7499.194', '144.0.7559.133')).toBe(-1)
    expect(compareVersions('144.0.7559.132', '144.0.7559.133')).toBe(-1)
  })

  it('缺失段按 0 处理', () => {
    expect(compareVersions('144', '144.0.0.0')).toBe(0)
    expect(compareVersions('144.0.1', '144')).toBe(1)
  })

  it('任一版本非法返回 null', () => {
    expect(compareVersions('', '144')).toBeNull()
    expect(compareVersions('144', 'abc')).toBeNull()
  })
})

describe('isVersionAtLeast', () => {
  it('等于门槛通过', () => {
    expect(isVersionAtLeast('144.0.7559.133', '144.0.7559.133')).toBe(true)
  })

  it('高于门槛通过', () => {
    expect(isVersionAtLeast('145.0.0.0', '144.0.7559.133')).toBe(true)
  })

  it('低于门槛不通过', () => {
    expect(isVersionAtLeast('143.0.7499.194', '144.0.7559.133')).toBe(false)
  })

  it('缺失或非法版本不通过', () => {
    expect(isVersionAtLeast(null, '144.0.7559.133')).toBe(false)
    expect(isVersionAtLeast('', '144.0.7559.133')).toBe(false)
    expect(isVersionAtLeast('unknown', '144.0.7559.133')).toBe(false)
  })
})
