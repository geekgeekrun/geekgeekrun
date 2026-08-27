import { describe, it, expect } from 'vitest'
import {
  toAppCookie,
  toAppCookieList,
  toPlaywrightCookie,
  toPlaywrightCookieList,
  DEFAULT_COOKIE_URL
} from './cookie.mjs'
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

// —— 反向转换：应用落盘 cookie → context.addCookies() 入参 ——

// 取自真实落盘样本的**形状**（值已替换）：EditThisCookie / CDP 时代写入的字段组合。
const APP_STORED_SAMPLE = [
  {
    session: false,
    name: 'lastCity',
    value: '101010100',
    domain: '.zhipin.com',
    path: '/',
    expires: 1816013319,
    httpOnly: false,
    secure: false,
    // Playwright 不认的字段（落盘里实际存在）
    priority: 'Medium',
    size: 17,
    sourceScheme: 'Secure'
  },
  {
    session: true,
    name: '__g',
    value: '-',
    domain: '.zhipin.com',
    path: '/',
    expires: -1,
    httpOnly: false,
    secure: false
  }
]

describe('toPlaywrightCookie / toPlaywrightCookieList', () => {
  it('只保留 Playwright 认识的字段，剔除 session/priority/size/sourceScheme', () => {
    const out = toPlaywrightCookie(APP_STORED_SAMPLE[0])
    expect(Object.keys(out).sort()).toEqual(
      ['domain', 'expires', 'httpOnly', 'name', 'path', 'secure', 'value'].sort()
    )
    expect(out).toMatchObject({
      name: 'lastCity',
      value: '101010100',
      domain: '.zhipin.com',
      path: '/',
      expires: 1816013319,
      httpOnly: false,
      secure: false
    })
  })

  it('会话 cookie 不传 expires：session === true 或 expires === -1/缺省/非数字', () => {
    expect(toPlaywrightCookie(APP_STORED_SAMPLE[1])).not.toHaveProperty('expires')
    expect(
      toPlaywrightCookie({
        name: 'a',
        value: '1',
        session: true,
        expires: 123
      })
    ).not.toHaveProperty('expires')
    expect(
      toPlaywrightCookie({ name: 'a', value: '1', domain: 'x', path: '/' })
    ).not.toHaveProperty('expires')
    expect(
      toPlaywrightCookie({
        name: 'a',
        value: '1',
        domain: 'x',
        path: '/',
        expires: 'NaN'
      })
    ).not.toHaveProperty('expires')
  })

  it('sameSite：非 Strict/Lax/None 一律剥离（含旧落盘的 unspecified）', () => {
    const base = { name: 'a', value: '1', domain: '.zhipin.com', path: '/' }
    expect(toPlaywrightCookie({ ...base, sameSite: 'unspecified' })).not.toHaveProperty('sameSite')
    expect(toPlaywrightCookie({ ...base, sameSite: 'whatever' })).not.toHaveProperty('sameSite')
    expect(toPlaywrightCookie(base)).not.toHaveProperty('sameSite')
  })

  it('sameSite：大小写与 EditThisCookie 写法归一到 Playwright 枚举', () => {
    const base = { name: 'a', value: '1', domain: '.zhipin.com', path: '/' }
    expect(toPlaywrightCookie({ ...base, sameSite: 'lax' }).sameSite).toBe('Lax')
    expect(toPlaywrightCookie({ ...base, sameSite: 'Strict' }).sameSite).toBe('Strict')
    expect(toPlaywrightCookie({ ...base, sameSite: 'strict' }).sameSite).toBe('Strict')
    expect(toPlaywrightCookie({ ...base, sameSite: 'no_restriction', secure: true }).sameSite).toBe(
      'None'
    )
  })

  it('SameSite=None 未同时 secure 时剥离 sameSite（否则会被浏览器丢弃）', () => {
    const base = { name: 'a', value: '1', domain: '.zhipin.com', path: '/' }
    expect(toPlaywrightCookie({ ...base, sameSite: 'None', secure: false })).not.toHaveProperty(
      'sameSite'
    )
    expect(toPlaywrightCookie({ ...base, sameSite: 'None', secure: true }).sameSite).toBe('None')
  })

  it('domain/path 不全时改用 url 兜底（二者必给其一）', () => {
    const out = toPlaywrightCookie({ name: 'a', value: '1' })
    expect(out.url).toBe(DEFAULT_COOKIE_URL)
    expect(out).not.toHaveProperty('domain')
    expect(out).not.toHaveProperty('path')
    // 只缺 path 也走兜底
    const onlyDomain = toPlaywrightCookie({
      name: 'a',
      value: '1',
      domain: '.zhipin.com'
    })
    expect(onlyDomain.url).toBe(DEFAULT_COOKIE_URL)
    expect(onlyDomain).not.toHaveProperty('domain')
    // 可覆盖兜底 url
    expect(
      toPlaywrightCookie({ name: 'a', value: '1' }, { defaultUrl: 'https://x.test/' }).url
    ).toBe('https://x.test/')
  })

  it('value 非字符串被字符串化，缺 name 的条目被丢弃', () => {
    expect(toPlaywrightCookie({ name: 'a', domain: 'x', path: '/' }).value).toBe('')
    expect(toPlaywrightCookie({ name: 'a', value: 123, domain: 'x', path: '/' }).value).toBe('123')
    expect(toPlaywrightCookie({ value: '1' })).toBeNull()
    expect(toPlaywrightCookie(null)).toBeNull()
    expect(toPlaywrightCookieList([{ value: '1' }, { name: 'ok', value: '1' }])).toHaveLength(1)
  })

  it('非数组入参返回空数组', () => {
    expect(toPlaywrightCookieList(undefined)).toEqual([])
    expect(toPlaywrightCookieList(null)).toEqual([])
  })

  it('与 toAppCookieList 往返：Playwright 采集 → 落盘 → 回注，字段等价', () => {
    const roundTripped = toPlaywrightCookieList(toAppCookieList(PLAYWRIGHT_SAMPLE))
    // 非会话 cookie：字段与原始采集一致
    expect(roundTripped[0]).toEqual({
      name: 'lastCity',
      value: '101010100',
      domain: '.zhipin.com',
      path: '/',
      expires: 1816013319.401908,
      httpOnly: false,
      secure: false,
      sameSite: 'Lax'
    })
    // 会话 cookie：expires === -1 不再回传（Playwright 以「无 expires」表达会话 cookie）
    expect(roundTripped[1]).toEqual({
      name: '__g',
      value: '-',
      domain: '.zhipin.com',
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'Lax'
    })
  })

  it('真实落盘样本整批可转换，且无 Playwright 不认的字段残留', () => {
    const out = toPlaywrightCookieList(APP_STORED_SAMPLE)
    expect(out).toHaveLength(2)
    const allowed = new Set([
      'name',
      'value',
      'url',
      'domain',
      'path',
      'expires',
      'httpOnly',
      'secure',
      'sameSite'
    ])
    for (const cookie of out) {
      for (const key of Object.keys(cookie)) {
        expect(allowed.has(key)).toBe(true)
      }
    }
  })
})
