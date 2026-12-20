import { describe, it, expect } from 'vitest'
import { authorizeRequest, isAllowedHost, isAllowedOrigin } from './auth/authorize.js'

const TOKEN = 'the-token'

describe('来源与 Host 判定', () => {
  it('无 Origin 放行：非浏览器客户端（Node / CLI / MCP）不发该头', () => {
    expect(isAllowedOrigin(undefined)).toBe(true)
    expect(isAllowedOrigin('')).toBe(true)
  })

  it('Electron 渲染层的 file:// 与 null 放行', () => {
    expect(isAllowedOrigin('file://')).toBe(true)
    expect(isAllowedOrigin('null')).toBe(true)
  })

  it('回环 http 放行（开发态 Vite / 将来的浏览器 UI）', () => {
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true)
    expect(isAllowedOrigin('http://127.0.0.1:5173')).toBe(true)
  })

  it('外部来源拒绝', () => {
    expect(isAllowedOrigin('https://evil.example.com')).toBe(false)
    expect(isAllowedOrigin('http://evil.example.com:5173')).toBe(false)
    expect(isAllowedOrigin('不是一个 URL')).toBe(false)
  })

  it('Host 必须是回环——这是 DNS rebinding 的正面防线', () => {
    expect(isAllowedHost('127.0.0.1:1234')).toBe(true)
    expect(isAllowedHost('localhost:1234')).toBe(true)
    expect(isAllowedHost('[::1]:1234')).toBe(true)
    expect(isAllowedHost('rebind.example.com:1234')).toBe(false)
    expect(isAllowedHost(undefined)).toBe(false)
  })
})

describe('authorizeRequest', () => {
  const loopback = { host: '127.0.0.1:1234' }

  it('令牌正确则放行', () => {
    expect(
      authorizeRequest({ ...loopback, authorization: `Bearer ${TOKEN}` }, TOKEN)
    ).toEqual({ ok: true })
  })

  it('缺令牌 401', () => {
    expect(authorizeRequest({ ...loopback }, TOKEN)).toMatchObject({ ok: false, status: 401 })
  })

  it('错令牌 401', () => {
    expect(
      authorizeRequest({ ...loopback, authorization: 'Bearer nope' }, TOKEN)
    ).toMatchObject({ ok: false, status: 401 })
  })

  it('长度相同但内容不同的令牌同样 401（恒定时间比较不放水）', () => {
    const wrong = 'x'.repeat(TOKEN.length)
    expect(
      authorizeRequest({ ...loopback, authorization: `Bearer ${wrong}` }, TOKEN)
    ).toMatchObject({ ok: false, status: 401 })
  })

  it('非 Bearer 方案 401', () => {
    expect(
      authorizeRequest({ ...loopback, authorization: `Basic ${TOKEN}` }, TOKEN)
    ).toMatchObject({ ok: false, status: 401 })
  })

  it('来源不合法 403——即使令牌正确', () => {
    expect(
      authorizeRequest(
        { ...loopback, authorization: `Bearer ${TOKEN}`, origin: 'https://evil.example.com' },
        TOKEN
      )
    ).toMatchObject({ ok: false, status: 403 })
  })

  it('Host 非回环 403——即使令牌正确', () => {
    expect(
      authorizeRequest({ host: 'rebind.example.com', authorization: `Bearer ${TOKEN}` }, TOKEN)
    ).toMatchObject({ ok: false, status: 403 })
  })

  it('免令牌端点仍然要过来源与 Host 校验', () => {
    expect(authorizeRequest({ ...loopback }, TOKEN, { requireToken: false })).toEqual({ ok: true })
    expect(
      authorizeRequest({ host: 'rebind.example.com' }, TOKEN, { requireToken: false })
    ).toMatchObject({ ok: false, status: 403 })
  })
})
