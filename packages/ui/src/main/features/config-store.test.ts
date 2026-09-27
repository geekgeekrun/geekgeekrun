import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * 配置读写的统一出口。
 *
 * 重点在**退化路径**：界面的可用性不该绑死在守护进程上。守护进程不可达时，
 * 保存按钮仍要能用（退化为直接落盘并打日志），而不是静默失败。
 */

const readDaemonEndpoint = vi.hoisted(() => vi.fn())
vi.mock('./daemon-endpoint', () => ({ readDaemonEndpoint }))

const readConfigFileDirect = vi.hoisted(() => vi.fn(() => ({ from: 'disk' })))
const writeConfigFileDirect = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  readConfigFile: readConfigFileDirect,
  writeConfigFile: writeConfigFileDirect
}))

import { readConfig, writeConfig } from './config-store'

const realFetch = globalThis.fetch
const EP = { endpoint: 'http://127.0.0.1:4100', token: 'tok' }

beforeEach(() => {
  vi.clearAllMocks()
  readConfigFileDirect.mockReturnValue({ from: 'disk' })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

describe('正常路径：经守护进程', () => {
  it('读走 GET /api/config/:name，带 Bearer 令牌', async () => {
    readDaemonEndpoint.mockReturnValue(EP)
    const spy = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('http://127.0.0.1:4100/api/config/llm.json')
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
      return new Response(JSON.stringify({ data: { from: 'daemon' }, mtime: 1 }), { status: 200 })
    })
    globalThis.fetch = spy as never

    await expect(readConfig('llm.json')).resolves.toEqual({ from: 'daemon' })
    expect(readConfigFileDirect, '守护进程给了结果就不该再读盘').not.toHaveBeenCalled()
  })

  it('写走 PUT，body 是 { data }', async () => {
    readDaemonEndpoint.mockReturnValue(EP)
    const spy = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe('PUT')
      expect(init.body).toBe(JSON.stringify({ data: { a: 1 } }))
      return new Response(JSON.stringify({ mtime: 2 }), { status: 200 })
    })
    globalThis.fetch = spy as never

    await writeConfig('llm.json', { a: 1 })
    expect(writeConfigFileDirect, '成功时不该再落盘一次').not.toHaveBeenCalled()
  })
})

describe('退化路径：守护进程不可达', () => {
  it('锁文件缺失 → 读回落读盘', async () => {
    readDaemonEndpoint.mockReturnValue(null)
    await expect(readConfig('llm.json')).resolves.toEqual({ from: 'disk' })
  })

  it('锁文件缺失 → 写回落落盘，且打日志（不静默）', async () => {
    readDaemonEndpoint.mockReturnValue(null)
    await writeConfig('llm.json', { a: 1 })
    expect(writeConfigFileDirect).toHaveBeenCalledWith('llm.json', { a: 1 })
    expect(console.warn).toHaveBeenCalled()
  })

  it('连接失败（fetch 抛错）→ 写仍然落盘', async () => {
    readDaemonEndpoint.mockReturnValue(EP)
    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED')
    }) as never
    await writeConfig('boss.json', { x: 1 })
    expect(writeConfigFileDirect).toHaveBeenCalledWith('boss.json', { x: 1 })
  })

  it('守护进程返回非 2xx → 写回落落盘并告警', async () => {
    readDaemonEndpoint.mockReturnValue(EP)
    globalThis.fetch = (async () => new Response('nope', { status: 400 })) as never
    await writeConfig('boss.json', { x: 1 })
    expect(writeConfigFileDirect).toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalled()
  })

  it('守护进程说没有这个文件（data=null）→ 读回落读盘', async () => {
    readDaemonEndpoint.mockReturnValue(EP)
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ data: null, mtime: 0 }), { status: 200 })) as never
    await expect(readConfig('llm.json')).resolves.toEqual({ from: 'disk' })
  })
})
