import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 规范 `runner-runtime`「运行时能力的如实告知」：
 * 不兼容的运行时 **MUST NOT 表现为任务启动后的莫名崩溃**，要在**选择时**告知。
 *
 * 此前这条完全没实现——`runtime.json` 写 `kind: "node"` 会被照单全收，
 * 然后 worker 被 `node out/main/index.js` 拉起、立刻 `ERR_REQUIRE_ESM`
 * （CJS 产物 + 依赖链里有 ESM 包），daemon 只看到短命退出、每 2 秒重启一次。
 * 用户完全无从知道原因。P6 那条「手工验证：指定系统 Node 路径跑完一轮」
 * 从未做过，正是它本该抓到的。
 */

let daemon: DaemonServiceHandle
let runtimeDir: string
let prev: string | undefined

beforeAll(async () => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-rt-disc-'))
  process.env[RUNTIME_DIR_ENV_KEY] = runtimeDir
  // 写一个「看起来完全合法」的非默认运行时配置
  fs.mkdirSync(path.join(runtimeDir, 'config'), { recursive: true })
  fs.writeFileSync(
    path.join(runtimeDir, 'config', 'runtime.json'),
    JSON.stringify({ kind: 'node', path: process.execPath })
  )
  daemon = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(runtimeDir, 'run', 'daemon.lock'),
    keepAlive: true
  })
})

afterAll(async () => {
  try {
    await daemon.close()
  } catch {
    /* 已关 */
  }
  if (prev === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prev
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

const getRuntimes = async () =>
  (await (
    await fetch(`http://127.0.0.1:${daemon.port}/api/runtimes`, {
      headers: { authorization: `Bearer ${daemon.token}` }
    })
  ).json()) as {
    resolved: { kind: string }
    activeKind: string
    candidates: Array<{ kind: string; compatible: boolean; incompatibleReason: string | null }>
  }

describe('运行时能力的如实告知', () => {
  it('配了不兼容的运行时 → 实际生效的仍是 electron（而不是放行后让任务崩）', async () => {
    const body = await getRuntimes()
    expect(body.resolved.kind).toBe('electron')
    expect(body.activeKind).toBe('electron')
  })

  it('候选列表逐个给出可用性与不可用原因', async () => {
    const body = await getRuntimes()
    const byKind = Object.fromEntries(body.candidates.map((c) => [c.kind, c]))

    expect(byKind.electron.compatible).toBe(true)
    expect(byKind.electron.incompatibleReason).toBeNull()

    for (const kind of ['node', 'bun', 'deno', 'custom']) {
      expect(byKind[kind].compatible, kind).toBe(false)
      expect(byKind[kind].incompatibleReason, kind).toBeTruthy()
      // 原因要能让人看懂为什么，而不是一句「不支持」
      expect(byKind[kind].incompatibleReason, kind).toMatch(/ERR_REQUIRE_ESM|Electron/)
    }
  })

  it('原因里写明了解除条件，而不是只说不行', async () => {
    const body = await getRuntimes()
    const node = body.candidates.find((c) => c.kind === 'node')!
    expect(node.incompatibleReason).toMatch(/解除条件/)
  })
})
