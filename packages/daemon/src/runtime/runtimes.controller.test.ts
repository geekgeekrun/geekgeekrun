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
    // 默认运行时不再为任务注入 Node 模式；runAsNode 只属于守护进程自身
    expect(body.resolved.env ?? {}).not.toHaveProperty('ELECTRON_RUN_AS_NODE')
  })

  it('无令牌 → 401', async () => {
    const r = await fetch('http://127.0.0.1:' + handle.port + '/api/runtimes')
    expect(r.status).toBe(401)
  })

  it('写 runtime.json 指向 node → **回退 electron** 并在 candidates 里说明原因', async () => {
    // 行为在 2026-09-27 变更：此前 resolved 会真的变成 node spec，于是 worker 被
    // `node out/main/index.js` 拉起，立刻 ERR_REQUIRE_ESM。规范
    // runner-runtime「运行时能力的如实告知」要求这种不兼容在**选择时**就说清楚。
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
      expect(body.activeKind, '不兼容 → 回退 electron').toBe('electron')
      const nodeCandidate = body.candidates.find((c: { kind: string }) => c.kind === 'node')
      expect(nodeCandidate.compatible).toBe(false)
      expect(nodeCandidate.incompatibleReason).toMatch(/ERR_REQUIRE_ESM/)
      expect(body.resolved.kind).toBe('electron')
      // config 仍如实回显用户写了什么——诊断需要区分「用户写了 X」与「实际生效 Y」
      expect(body.config.kind).toBe('node')
      expect(body.config.path).toBe(nodeExec)
      expect(body.activeProbe.ok).toBe(true)
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true })
    }
  })
})
