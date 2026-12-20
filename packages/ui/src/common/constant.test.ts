import { describe, it, expect } from 'vitest'
import {
  SINGLE_ITEM_DEFAULT_SERVE_WEIGHT,
  EXPECT_CHROMIUM_BUILD_ID,
  DEFAULT_CONSTANT_OPEN_CONTENT_SEGS
} from './constant'

describe('common/constant', () => {
  it('SINGLE_ITEM_DEFAULT_SERVE_WEIGHT 为 1', () => {
    expect(SINGLE_ITEM_DEFAULT_SERVE_WEIGHT).toBe(1)
  })

  it('EXPECT_CHROMIUM_BUILD_ID 为固定版本号字符串', () => {
    expect(EXPECT_CHROMIUM_BUILD_ID).toBe('139.0.7258.154')
    expect(EXPECT_CHROMIUM_BUILD_ID).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
  })

  it('DEFAULT_CONSTANT_OPEN_CONTENT_SEGS 为含两段非空文案的数组', () => {
    expect(Array.isArray(DEFAULT_CONSTANT_OPEN_CONTENT_SEGS)).toBe(true)
    expect(DEFAULT_CONSTANT_OPEN_CONTENT_SEGS).toHaveLength(2)
    for (const seg of DEFAULT_CONSTANT_OPEN_CONTENT_SEGS) {
      expect(typeof seg).toBe('string')
      expect(seg.trim().length).toBeGreaterThan(0)
    }
  })
})
