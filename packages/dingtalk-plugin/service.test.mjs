import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createTextMessage, requestDingtalkNotify } from './service.mjs'

describe('createTextMessage', () => {
  it('构造标准 text 消息结构', () => {
    const msg = createTextMessage('hello')
    expect(msg.dingtalkRequestBody).toEqual({
      msgtype: 'text',
      text: { content: 'hello' }
    })
  })

  it('content 强制转为字符串', () => {
    const msg = createTextMessage(123)
    expect(msg.dingtalkRequestBody.text.content).toBe('123')
    expect(typeof msg.dingtalkRequestBody.text.content).toBe('string')
  })

  it('insertedTime 为 Date 实例且接近当前时刻', () => {
    const before = Date.now()
    const msg = createTextMessage('x')
    const after = Date.now()
    expect(msg.insertedTime).toBeInstanceOf(Date)
    expect(msg.insertedTime.getTime()).toBeGreaterThanOrEqual(before)
    expect(msg.insertedTime.getTime()).toBeLessThanOrEqual(after)
  })
})

describe('requestDingtalkNotify', () => {
  let fetchMock

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ errcode: 0 }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('拼接 access_token query 并 POST 到钉钉机器人接口', async () => {
    await requestDingtalkNotify('my-token', '{"foo":"bar"}')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [urlArg, optArg] = fetchMock.mock.calls[0]
    const url = urlArg instanceof URL ? urlArg : new URL(urlArg)
    expect(url.origin + url.pathname).toBe('https://oapi.dingtalk.com/robot/send')
    expect(url.searchParams.get('access_token')).toBe('my-token')

    expect(optArg.method).toBe('post')
    expect(optArg.headers['Content-Type']).toBe('application/json')
    expect(optArg.body).toBe('{"foo":"bar"}')
  })

  it('body 原样透传（不做二次序列化）', async () => {
    const raw = JSON.stringify({ msgtype: 'text', text: { content: 'abc' } })
    await requestDingtalkNotify('t', raw)
    expect(fetchMock.mock.calls[0][1].body).toBe(raw)
  })

  it('返回 fetch 的响应对象', async () => {
    const res = await requestDingtalkNotify('t', '{}')
    expect(res.ok).toBe(true)
    await expect(res.json()).resolves.toEqual({ errcode: 0 })
  })

  it('对 access_token 做 URL 编码', async () => {
    await requestDingtalkNotify('a b&c', '{}')
    const urlArg = fetchMock.mock.calls[0][0]
    const url = urlArg instanceof URL ? urlArg : new URL(urlArg)
    expect(url.searchParams.get('access_token')).toBe('a b&c')
    expect(url.toString()).toContain('access_token=a+b%26c')
  })
})
