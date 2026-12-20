import { describe, it, expect } from 'vitest'
import { checkCookieListFormat } from './cookie'

const REQUIRED_KEYS = ['name', 'value', 'domain', 'path', 'secure', 'session', 'httpOnly']

const makeValidCookie = (overrides: Record<string, unknown> = {}) => ({
  name: 'wt2',
  value: 'abc',
  domain: '.zhipin.com',
  path: '/',
  secure: true,
  session: false,
  httpOnly: true,
  ...overrides
})

describe('common/utils/cookie checkCookieListFormat', () => {
  it('全部字段齐全的单条 cookie 通过校验', () => {
    expect(checkCookieListFormat([makeValidCookie()])).toBe(true)
  })

  it('多条齐全 cookie 通过校验', () => {
    expect(
      checkCookieListFormat([makeValidCookie(), makeValidCookie({ name: 'geek_zp_token' })])
    ).toBe(true)
  })

  it('含额外字段（如 expires）仍通过校验', () => {
    expect(checkCookieListFormat([makeValidCookie({ expires: 123456 })])).toBe(true)
  })

  it.each(REQUIRED_KEYS)('缺少必填字段 %s 时校验不通过', (missingKey) => {
    const cookie = makeValidCookie()
    delete (cookie as Record<string, unknown>)[missingKey]
    expect(checkCookieListFormat([cookie])).toBe(false)
  })

  it('列表中任一条不合法即整体不通过', () => {
    const bad = makeValidCookie()
    delete (bad as Record<string, unknown>).domain
    expect(checkCookieListFormat([makeValidCookie(), bad])).toBe(false)
  })

  it('空数组视为不通过（falsy）', () => {
    expect(checkCookieListFormat([])).toBeFalsy()
  })

  it('非数组输入不通过', () => {
    // @ts-expect-error 故意传入非法类型
    expect(checkCookieListFormat(null)).toBeFalsy()
    // @ts-expect-error 故意传入非法类型
    expect(checkCookieListFormat({})).toBeFalsy()
    // @ts-expect-error 故意传入非法类型
    expect(checkCookieListFormat('cookie')).toBeFalsy()
  })
})
