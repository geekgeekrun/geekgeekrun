import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '@geekgeekrun/daemon'
import { getRuntimeFolderPath, RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import {
  connectToDaemon,
  sendToDaemon,
  closeDaemonClient,
  getSessionId,
  MAPPED_MESSAGE_TYPES
} from './connect-to-daemon'

/**
 * 契约测试：`connect-to-daemon` 的每一条 type 映射，都要能被真实守护进程接住。
 *
 * **不 mock 传输层**——这正是本用例存在的理由。`run-common.test.ts` 把整个
 * `connect-to-daemon` 模块 vi.mock 掉，断言的是「用什么参数调了它」，
 * 而不是「对端存不存在」。结果是 `user-process-register → POST /api/sessions`
 * 这条映射指向一个守护进程**根本没有实现**的端点（SessionsController 只有
 * @Get()），恒 404，却一路绿灯——点「运行」不启动任何任务。
 *
 * 所以这里起真实 daemon、走真实 HTTP，逐条验证不返回 4xx/5xx。
 */

let daemon: DaemonServiceHandle
let runtimeDir: string
let previousRuntimeDir: string | undefined
let lockFilePath: string

beforeAll(async () => {
  // 本文件**独占**一个运行时目录。
  //
  // 被测代码里的 readDaemonEndpoint() 走 getRuntimeFolderPath() 读默认锁路径，
  // 若沿用共享的隔离 HOME，同一 worker 内的其它 daemon 用例会跟它抢同一个锁文件
  // （它们 close() 时会把锁删掉），表现为本文件偶发地读不到 endpoint、
  // sendToDaemon 返回 undefined。getRuntimeFolderPath 是每次调用现读 env 的纯函数，
  // 所以在这里改 env 即可生效。
  previousRuntimeDir = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-contract-'))
  process.env[RUNTIME_DIR_ENV_KEY] = runtimeDir

  lockFilePath = path.join(getRuntimeFolderPath(), 'run', 'daemon.lock')
  fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
  daemon = await bootstrapDaemonService({
    version: '0.0.0-contract-test',
    lockFilePath,
    keepAlive: true
  })
  await connectToDaemon()
})

afterAll(async () => {
  closeDaemonClient()
  try {
    await daemon.close()
  } catch {
    /* 已关 */
  }
  if (previousRuntimeDir === undefined) {
    delete process.env[RUNTIME_DIR_ENV_KEY]
  } else {
    process.env[RUNTIME_DIR_ENV_KEY] = previousRuntimeDir
  }
  try {
    fs.rmSync(runtimeDir, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
})

describe('会话身份', () => {
  it('建连后能拿到守护进程下发的 sessionId', () => {
    expect(getSessionId()).toMatch(/^[0-9a-f-]{36}$/)
  })
})

describe('每条 type 映射都打得通（不 mock 传输层）', () => {
  const IDLE = { command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'] }

  /** 本 describe 里逐条验证过的 type。与映射表比对，防止新增映射漏测。 */
  const covered = new Set<string>()
  const cover = <T>(type: string, run: () => Promise<T>): Promise<T> => {
    covered.add(type)
    return run()
  }

  it('ping', async () => {
    await expect(
      cover('ping', () => sendToDaemon({ type: 'ping' }, { needCallback: true }))
    ).resolves.toBeDefined()
  })

  it('get-status', async () => {
    const res = (await cover('get-status', () =>
      sendToDaemon({ type: 'get-status' }, { needCallback: true })
    )) as { workers: unknown[] }
    expect(Array.isArray(res.workers)).toBe(true)
  })

  it('start-worker —— 并且带上了 owner（归属于本会话）', async () => {
    await expect(
      cover('start-worker', () =>
        sendToDaemon(
          { type: 'start-worker', workerId: 'contract-probe', ...IDLE },
          { needCallback: true }
        )
      )
    ).resolves.toBeDefined()

    // 起来的任务必须真的归在本会话名下，而不是悄悄落到 detached
    const res = await fetch(`http://127.0.0.1:${daemon.port}/api/tasks`, {
      headers: { authorization: `Bearer ${daemon.token}` }
    })
    const body = (await res.json()) as { workers: Array<{ workerId: string; owner?: string }> }
    const probe = body.workers.find((w) => w.workerId === 'contract-probe')
    expect(probe, '任务应当已启动').toBeDefined()
    expect(probe!.owner).toBe(`session:${getSessionId()}`)
  })

  it('check-should-exit', async () => {
    await expect(
      cover('check-should-exit', () =>
        sendToDaemon(
          { type: 'check-should-exit', workerId: 'contract-probe' },
          { needCallback: true }
        )
      )
    ).resolves.toBeDefined()
  })

  it('request-sage-time-skip / check-sage-time-skip —— 读取即清除', async () => {
    await expect(
      cover('request-sage-time-skip', () =>
        sendToDaemon(
          { type: 'request-sage-time-skip', workerId: 'contract-probe' },
          { needCallback: true }
        )
      )
    ).resolves.toMatchObject({ ok: true })

    const first = await cover('check-sage-time-skip', () =>
      sendToDaemon(
        { type: 'check-sage-time-skip', workerId: 'contract-probe' },
        { needCallback: true }
      )
    )
    expect(first).toMatchObject({ skipRequested: true })

    const second = await sendToDaemon(
      { type: 'check-sage-time-skip', workerId: 'contract-probe' },
      { needCallback: true }
    )
    expect(second).toMatchObject({ skipRequested: false })
  })

  it('get-sage-time-state —— worker 启动时取回上一份运行态', async () => {
    const res = await cover('get-sage-time-state', () =>
      sendToDaemon(
        { type: 'get-sage-time-state', workerId: 'contract-probe' },
        { needCallback: true }
      )
    )
    // 该探针没有上报过摸鱼状态：接口存在且如实返回 null
    expect(res).toMatchObject({ state: null })
  })

  it('worker-heartbeat —— 并且对端认得这个 worker', async () => {
    const result = await cover('worker-heartbeat', () =>
      sendToDaemon({ type: 'worker-heartbeat', workerId: 'contract-probe' }, { needCallback: true })
    )
    // accepted=false 意味着对端不认得这个 workerId，心跳等于白发
    expect(result).toMatchObject({ accepted: true })
  })

  it('worker-screenshot', async () => {
    await expect(
      cover('worker-screenshot', () =>
        sendToDaemon(
          {
            type: 'worker-screenshot',
            workerId: 'contract-probe',
            data: { screenshot: 'data:image/png;base64,iVBORw0KGgo=' }
          },
          { needCallback: true }
        )
      )
    ).resolves.toBeDefined()
  })

  it('worker-to-gui-message', async () => {
    await expect(
      cover('worker-to-gui-message', () =>
        sendToDaemon(
          { type: 'worker-to-gui-message', workerId: 'contract-probe', data: { type: 'noop' } },
          { needCallback: true }
        )
      )
    ).resolves.toBeDefined()
  })

  it('stop-worker', async () => {
    await expect(
      cover('stop-worker', () =>
        sendToDaemon({ type: 'stop-worker', workerId: 'contract-probe' }, { needCallback: true })
      )
    ).resolves.toBeDefined()
  })

  it('映射表里的每一条 type 都被上面的用例覆盖到了', () => {
    // 必须放在本 describe 的最后：vitest 按声明顺序执行，此时 covered 才是全的。
    // 新增一条映射却忘了验证对端是否存在，这里会直接红。
    expect([...MAPPED_MESSAGE_TYPES].sort()).toEqual([...covered].sort())
  })

  it('未知 type 不会伪装成成功（返回 undefined 而不是抛/静默 200）', async () => {
    await expect(
      sendToDaemon({ type: 'no-such-type' }, { needCallback: true })
    ).resolves.toBeUndefined()
  })
})
