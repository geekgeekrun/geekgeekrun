import { describe, it, expect } from 'vitest'
import { getModelHashId } from './model-hash.js'

describe('getModelHashId', () => {
  const url = 'https://api.test.com/v1'
  const secret = 'sk-1234567890abcdef'
  const model = 'test-model'

  it('输出小写十六进制 64 位', () => {
    expect(getModelHashId(url, secret, model)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('相同输入稳定', () => {
    expect(getModelHashId(url, secret, model)).toBe(getModelHashId(url, secret, model))
  })

  it('换密钥 / 换模型 / 换地址都会得到不同哈希', () => {
    const base = getModelHashId(url, secret, model)
    expect(getModelHashId(url, `${secret}-x`, model)).not.toBe(base)
    expect(getModelHashId(url, secret, `${model}-x`)).not.toBe(base)
    expect(getModelHashId(`${url}/x`, secret, model)).not.toBe(base)
  })

  it('null/undefined 与空串等价', () => {
    expect(getModelHashId(null, undefined, '')).toBe(getModelHashId('', '', ''))
  })
})
