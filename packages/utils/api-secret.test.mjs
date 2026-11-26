import { describe, it, expect } from 'vitest'
import { maskApiSecret } from './api-secret.mjs'

describe('maskApiSecret', () => {
  it('长度 ≥ 8 时保留首尾各 4 位', () => {
    expect(maskApiSecret('sk-1234567890abcdef')).toBe('sk-1***cdef')
  })

  it('长度不足 8 时只给 ***', () => {
    expect(maskApiSecret('short')).toBe('***')
    expect(maskApiSecret('1234567')).toBe('***')
  })

  it('ollama 原样保留', () => {
    expect(maskApiSecret('ollama')).toBe('ollama')
  })

  it('空值、空白与非字符串返回空串', () => {
    expect(maskApiSecret('')).toBe('')
    expect(maskApiSecret('   ')).toBe('')
    expect(maskApiSecret(null)).toBe('')
    expect(maskApiSecret(undefined)).toBe('')
    expect(maskApiSecret(123)).toBe('')
  })

  it('恰好 8 位时前后段不重叠地保留', () => {
    expect(maskApiSecret('abcdefgh')).toBe('abcd***efgh')
  })
})
