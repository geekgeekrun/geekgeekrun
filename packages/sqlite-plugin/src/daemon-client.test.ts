import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { readDaemonEndpoint, daemonGet, daemonPost } from './daemon-client.js'

/**
 * sqlite-plugin 的 daemon HTTP 客户端。
 *
 * 此前**零覆盖**——而它是这个包迁成端点化之后的全部对外通路：锁文件读不到、
 * 响应非 2xx、响应体为空，这三种情形各有各的处理方式，出错时的表现差别很大
 * （抛错 vs 返回 null）。用真实临时锁文件 + 假 fetch 覆盖。
 */

let runtimeDir: string
let prevRuntimeDir: string | undefined
const realFetch = globalThis.fetch

function writeLock(port: number, token: string) {
  const dir = path.join(runtimeDir, 'run')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'daemon.lock'), JSON.stringify({ port, token }))
}

beforeEach(() => {
  prevRuntimeDir = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sp-client-'))
  process.env[RUNTIME_DIR_ENV_KEY] = runtimeDir
})

afterEach(() => {
  globalThis.fetch = realFetch
  if (prevRuntimeDir === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prevRuntimeDir
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

describe('readDaemonEndpoint', () => {
  it('锁文件不存在时返回 null', () => {
    expect(readDaemonEndpoint()).toBeNull()
  })

  it('锁文件损坏时返回 null，不抛错', () => {
    fs.mkdirSync(path.join(runtimeDir, 'run'), { recursive: true })
    fs.writeFileSync(path.join(runtimeDir, 'run', 'daemon.lock'), '{ 不是 json')
    expect(readDaemonEndpoint()).toBeNull()
  })

  it('端口非法时返回 null', () => {
    writeLock(0, 'tok')
    expect(readDaemonEndpoint()).toBeNull()
  })

  it('正常锁文件解析出 endpoint 与 token', () => {
    writeLock(41234, 'tok-abc')
    expect(readDaemonEndpoint()).toEqual({ endpoint: 'http://127.0.0.1:41234', token: 'tok-abc' })
  })
})

describe('daemonGet / daemonPost', () => {
  it('守护进程未启动时抛出可读的错误', async () => {
    await expect(daemonGet('/api/x')).rejects.toThrow(/daemon 未启动/)
    await expect(daemonPost('/api/x', {})).rejects.toThrow(/daemon 未启动/)
  })

  it('GET 带上 Bearer 令牌并解析 JSON', async () => {
    writeLock(41234, 'tok-abc')
    const spy = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('http://127.0.0.1:41234/api/records/x')
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-abc')
      return new Response(JSON.stringify({ ok: 1 }), { status: 200 })
    })
    globalThis.fetch = spy as never
    await expect(daemonGet('/api/records/x')).resolves.toEqual({ ok: 1 })
    expect(spy).toHaveBeenCalledOnce()
  })

  it('GET 空响应体返回 null 而不是抛错', async () => {
    writeLock(41234, 'tok')
    globalThis.fetch = (async () => new Response('', { status: 200 })) as never
    await expect(daemonGet('/api/records/x')).resolves.toBeNull()
  })

  it('GET 响应体不是 JSON 时返回 null 而不是抛错', async () => {
    writeLock(41234, 'tok')
    globalThis.fetch = (async () => new Response('not json', { status: 200 })) as never
    await expect(daemonGet('/api/records/x')).resolves.toBeNull()
  })

  it('GET 非 2xx 时抛错，且错误信息里带上状态码与响应体', async () => {
    writeLock(41234, 'tok')
    globalThis.fetch = (async () => new Response('boom', { status: 500 })) as never
    await expect(daemonGet('/api/records/x')).rejects.toThrow(/HTTP 500 boom/)
  })

  it('POST 送出 JSON body 与 Content-Type', async () => {
    writeLock(41234, 'tok')
    const spy = vi.fn(async (_url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
      expect(init.body).toBe(JSON.stringify({ a: 1 }))
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    globalThis.fetch = spy as never
    await expect(daemonPost('/api/records/y', { a: 1 })).resolves.toEqual({ ok: true })
  })

  it('POST 非 2xx 时抛错', async () => {
    writeLock(41234, 'tok')
    globalThis.fetch = (async () => new Response('nope', { status: 400 })) as never
    await expect(daemonPost('/api/records/y', {})).rejects.toThrow(/HTTP 400 nope/)
  })
})

describe('dry-run', () => {
  it('模拟运行不读写真实守护进程', async () => {
    const spy = vi.fn()
    globalThis.fetch = spy as never
    const prev = process.env.GEEKGEEKRUN_DRY_RUN
    process.env.GEEKGEEKRUN_DRY_RUN = '1'
    try {
      await expect(daemonGet('/api/records/x')).resolves.toBeNull()
      await expect(daemonPost('/api/records/y', {})).resolves.toBeUndefined()
      expect(spy).not.toHaveBeenCalled()
    } finally {
      if (prev === undefined) delete process.env.GEEKGEEKRUN_DRY_RUN
      else process.env.GEEKGEEKRUN_DRY_RUN = prev
    }
  })
})
