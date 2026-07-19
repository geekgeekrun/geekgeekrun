import { describe, it, expect } from 'vitest'
import { toAppCookie, toAppCookieList } from './cookie.mjs'
// 直接对拍应用侧真实校验器，确保补齐后的 cookie 能通过（跨包相对路径引用其纯逻辑）。
import { checkCookieListFormat } from '../../ui/src/common/utils/cookie.ts'

// 取自真实 Playwright 采集样本（截断）：Playwright 的 context.cookies() 形状——无 session。
const PLAYWRIGHT_SAMPLE = [
  {
    name: 'lastCity',
    value: '101010100',
    domain: '.zhipin.com',
    path: '/',
    expires: 1816013319.401908,
    httpOnly: false,
    secure: false,
    sameSite: 'Lax'
  },
  {
    name: '__g',
    value: '-',
    domain: '.zhipin.com',
    path: '/',
    expires: -1, // 会话 cookie
    httpOnly: false,
    secure: false,
    sameSite: 'Lax'
  }
]

describe('toAppCookie / toAppCookieList', () => {
  it('补齐 session 字段：expires === -1 → true，有真实过期 → false', () => {
    expect(toAppCookie(PLAYWRIGHT_SAMPLE[0]).session).toBe(false)
    expect(toAppCookie(PLAYWRIGHT_SAMPLE[1]).session).toBe(true)
  })

  it('保留原有字段，不丢失 value/domain/expires 等', () => {
    const out = toAppCookie(PLAYWRIGHT_SAMPLE[0])
    expect(out).toMatchObject({
      name: 'lastCity',
      value: '101010100',
      domain: '.zhipin.com',
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'Lax'
    })
    expect(out.expires).toBe(1816013319.401908)
  })

  it('expires 缺省/为 null 也判为 session', () => {
    expect(toAppCookie({ name: 'a', value: '1' }).session).toBe(true)
    expect(toAppCookie({ name: 'a', value: '1', expires: null }).session).toBe(true)
  })

  it('非数组入参返回空数组', () => {
    expect(toAppCookieList(undefined)).toEqual([])
    expect(toAppCookieList(null)).toEqual([])
  })

  it('原始 Playwright cookie 通不过应用校验（缺 session），补齐后通过', () => {
    // 复现用户遇到的「部分字段缺失」：原始样本被判非法
    expect(checkCookieListFormat(PLAYWRIGHT_SAMPLE)).toBeFalsy()
    // 补齐 session 后通过
    expect(Boolean(checkCookieListFormat(toAppCookieList(PLAYWRIGHT_SAMPLE)))).toBe(true)
  })
})
