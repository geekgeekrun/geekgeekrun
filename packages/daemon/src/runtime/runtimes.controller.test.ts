import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService } from '../../src/index.ts'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

describe('RuntimesController /api/runtimes', () => {
  let handle: Awaited<ReturnType<typeof bootstrapDaemonService>>

  beforeAll(async () => {
    handle = await bootstrapDaemonService({ keepAlive: true })
    await new Promise(r => setTimeout(r, 200))
  }, 10000)

  afterAll(async () => { await handle.close() })

  it('无 runtime.json → usingDefault=true, kind=electron', async () => {
    const r = await fetch('http://127.0.0.1:' + handle.port + '/api/runtimes', {
      headers: { Authorization: 'Bearer ' + handle.token }
    })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.usingDefault).toBe(true)
    expect(body.activeKind).toBe('electron')
    expect(body.resolved.kind).toBe('electron')
    expect(body.activeProbe.ok).toBe(true)
    expect('ELECTRON_RUN_AS_NODE' in body.resolved.env).toBe(true)
  })

  it('无令牌 → 401', async () => {
    const r = await fetch('http://127.0.0.1:' + handle.port + '/api/runtimes')
    expect(r.status).toBe(401)
  })

  it('写 runtime.json 指向 node → resolved 覆盖 kind/path', async () => {
    const runtimeDir = getRuntimeFolderPath()
    const configDir = path.join(runtimeDir, 'config')
    fs.mkdirSync(configDir, { recursive: true })

    const nodeExec = process.execPath
    fs.writeFileSync(
      path.join(configDir, 'runtime.json'),
      JSON.stringify({ kind: 'node', path: nodeExec })
    )

    try {
      const r = await fetch('http://127.0.0.1:' + handle.port + '/api/runtimes', {
        headers: { Authorization: 'Bearer ' + handle.token }
      })
      expect(r.status).toBe(200)
      const body = await r.json()
      expect(body.usingDefault).toBe(false)
      expect(body.activeKind).toBe('node')
      expect(body.resolved.kind).toBe('node')
      expect(body.resolved.execPath).toBe(nodeExec)
      expect(body.config.kind).toBe('node')
      expect(body.config.path).toBe(nodeExec)
      // 没有 ELECTRON_RUN_AS_NODE
      expect(body.resolved.env).toBeNull()
      expect(body.activeProbe.ok).toBe(true)
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true })
    }
  })
})
