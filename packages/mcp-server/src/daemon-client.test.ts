import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { DaemonClient } from './daemon-client.js'

const saved = { ...process.env }
let tempDir: string | null = null

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in saved)) delete process.env[key]
  }
  Object.assign(process.env, saved)
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true })
    tempDir = null
  }
})

describe('DaemonClient 的默认发现路径', () => {
  it('从 GEEKGEEKRUN_HOME/run/daemon.lock 读连接信息（与守护进程同一个约定）', () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-client-'))
    process.env[RUNTIME_DIR_ENV_KEY] = tempDir

    const lockPath = path.join(tempDir, 'run', 'daemon.lock')
    fs.mkdirSync(path.dirname(lockPath), { recursive: true })
    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid: 1, port: 12345, token: 'token-abc', startedAt: Date.now() })
    )

    const client = new DaemonClient()
    expect(client.connect()).toBe(true)
    expect(client.getConnectionInfo()).toEqual({
      endpoint: 'http://127.0.0.1:12345',
      token: 'token-abc'
    })
  })

  it('owner 可以切换到 WS 会话下发的 session id', () => {
    const client = new DaemonClient({ owner: 'session:mcp-1' })
    expect(client.getOwner()).toBe('session:mcp-1')
    client.setOwner('session:from-ws')
    expect(client.getOwner()).toBe('session:from-ws')
  })

  it('锁文件不存在时 connect() 返回 false，getConnectionInfo() 为 null', () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-client-empty-'))
    process.env[RUNTIME_DIR_ENV_KEY] = tempDir

    const client = new DaemonClient()
    expect(client.connect()).toBe(false)
    expect(client.getConnectionInfo()).toBeNull()
  })
})
