import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// —— daemon 连接替身：sendToDaemon 按 payload.type 返回不同结果 ——
const sendToDaemon = vi.hoisted(() => vi.fn())
const daemonOn = vi.hoisted(() => vi.fn())
vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({
  sendToDaemon,
  daemonEE: { on: daemonOn }
}))

// —— 创建运行记录已改走守护进程 HTTP（P4 3.4）：替身锁文件读取与 client-sdk ——
const readDaemonEndpoint = vi.hoisted(() => vi.fn())
vi.mock('./daemon-endpoint', () => ({ readDaemonEndpoint }))
const createRunRecord = vi.hoisted(() => vi.fn())
const createDaemonClient = vi.hoisted(() => vi.fn(() => ({ createRunRecord })))
vi.mock('@geekgeekrun/client-sdk', () => ({ createDaemonClient }))

// relaunch-args 内部依赖 electron（node 测试环境没有），且是 dev/prod 入口参数的唯一来源，
// 直接替身：默认返回空数组（生产模式），dev 用例里再覆盖为绝对入口路径。
const getReLaunchEntryArgs = vi.hoisted(() => vi.fn<[], string[]>(() => []))
vi.mock('../utils/relaunch-args', () => ({ getReLaunchEntryArgs }))

// 启动任务前会先确保守护进程可用；单测里不真的探活 / spawn
const ensureDaemonReady = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../flow/OPEN_SETTING_WINDOW/launch-daemon', () => ({ ensureDaemonReady }))

import { runCommon } from './run-common'

const origArgv = process.argv
const origNodeEnv = process.env.NODE_ENV

beforeEach(() => {
  sendToDaemon.mockReset()
  daemonOn.mockReset()
  readDaemonEndpoint.mockReset()
  createRunRecord.mockReset()
  createDaemonClient.mockClear()
  ensureDaemonReady.mockReset()
  ensureDaemonReady.mockResolvedValue(undefined)
  readDaemonEndpoint.mockReturnValue({
    endpoint: 'http://127.0.0.1:59999',
    token: 'test-token',
    pid: 1234,
    version: null
  })
  getReLaunchEntryArgs.mockReset()
  getReLaunchEntryArgs.mockReturnValue([])
  process.argv = ['/usr/bin/node', '/app/entry.mjs']
})

afterEach(() => {
  process.argv = origArgv
  process.env.NODE_ENV = origNodeEnv
})

describe('runCommon —— 任务已在运行', () => {
  it('命中同 workerId 的运行中任务时，解析 run-record-id 并短路返回', async () => {
    sendToDaemon.mockImplementation(async (payload: { type: string }) => {
      if (payload.type === 'get-status') {
        return { workers: [{ workerId: 'auto-chat', args: ['--run-record-id=42'] }] }
      }
      return undefined
    })

    const res = await runCommon({ mode: 'auto-chat' })

    expect(res).toEqual({ runRecordId: 42, isAlreadyRunning: true })
    // 不应再保存新记录或启动 worker
    expect(createRunRecord).not.toHaveBeenCalled()
    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )
    expect(startWorkerCall).toBeUndefined()
  })

  it('已有 worker 时不调用 beforeStart（不覆盖运行快照）', async () => {
    sendToDaemon.mockImplementation(async (payload: { type: string }) => {
      if (payload.type === 'get-status') {
        return { workers: [{ workerId: 'auto-chat', args: ['--run-record-id=42'] }] }
      }
      return undefined
    })
    const beforeStart = vi.fn()

    await runCommon({ mode: 'auto-chat', beforeStart })

    expect(beforeStart).not.toHaveBeenCalled()
  })
})

describe('runCommon —— 新任务编排', () => {
  beforeEach(() => {
    sendToDaemon.mockImplementation(async (payload: { type: string }) => {
      if (payload.type === 'get-status') return { workers: [] }
      return undefined
    })
    createRunRecord.mockResolvedValue({ id: 7 })
  })

  it('注入不可自动重启退出码，并启动 worker（生产模式 args）', async () => {
    process.env.NODE_ENV = 'production'
    const res = await runCommon({ mode: 'auto-chat' })

    expect(res).toEqual({ runRecordId: 7 })

    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )!
    const payload = startWorkerCall[0] as {
      workerId: string
      command: string
      args: string[]
      env: Record<string, string>
    }
    expect(payload.workerId).toBe('auto-chat')
    expect(payload.command).toBe('/usr/bin/node')
    // 生产模式不带入口脚本路径
    expect(payload.args).toEqual(['--mode=auto-chat', '--run-record-id=7'])
    // 自 P3 起不再注入这个变量：是否重启由**退出原因**决定，不再由调用方预先声明
    // 一份「哪些码不重启」的清单。
    expect(payload.env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE).toBeUndefined()
    // 注册 worker-exited 监听
    expect(daemonOn).toHaveBeenCalledWith('message', expect.any(Function))
  })

  it('启动前先确保守护进程可用', async () => {
    process.env.NODE_ENV = 'production'
    await runCommon({ mode: 'auto-chat' })
    expect(ensureDaemonReady).toHaveBeenCalledTimes(1)
  })

  it('创建运行记录无响应时超时报错，不把界面永远挂在启动子进程', async () => {
    vi.useFakeTimers()
    try {
      createRunRecord.mockReturnValue(new Promise(() => {}))
      const promise = runCommon({ mode: 'auto-chat' })
      const assertion = expect(promise).rejects.toThrow('创建运行记录超时')
      await vi.advanceTimersByTimeAsync(10_000)
      await assertion
    } finally {
      vi.useRealTimers()
    }
  })

  it('beforeStart 在 start-worker 之前执行', async () => {
    process.env.NODE_ENV = 'production'
    const order: string[] = []
    sendToDaemon.mockImplementation(async (payload: { type: string }) => {
      if (payload.type === 'get-status') return { workers: [] }
      if (payload.type === 'start-worker') order.push('start-worker')
      return undefined
    })

    await runCommon({
      mode: 'auto-chat',
      beforeStart: () => {
        order.push('beforeStart')
      }
    })

    expect(order).toEqual(['beforeStart', 'start-worker'])
  })

  it('开发模式：args 前置由 getReLaunchEntryArgs 给出的绝对入口路径', async () => {
    process.env.NODE_ENV = 'development'
    // 开发模式下 getReLaunchEntryArgs 返回 app.getAppPath()（绝对应用根目录）
    getReLaunchEntryArgs.mockReturnValue(['/abs/app/root'])
    await runCommon({ mode: 'auto-chat' })
    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )!
    const payload = startWorkerCall[0] as { args: string[] }
    expect(payload.args).toEqual(['/abs/app/root', '--mode=auto-chat', '--run-record-id=7'])
  })

  it('无 run record 时 run-record-id 兜底为 0', async () => {
    process.env.NODE_ENV = 'production'
    createRunRecord.mockResolvedValue(undefined)
    const res = await runCommon({ mode: 'auto-chat' })
    expect(res).toEqual({ runRecordId: undefined })
    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )!
    expect((startWorkerCall[0] as { args: string[] }).args).toEqual([
      '--mode=auto-chat',
      '--run-record-id=0'
    ])
  })

  it('模拟运行：注入额外 env 且不创建运行记录', async () => {
    process.env.NODE_ENV = 'production'
    const res = await runCommon({
      mode: 'auto-chat',
      createRunRecord: false,
      extraEnv: {
        GEEKGEEKRUN_DRY_RUN: '1',
        GEEKGEEKRUN_MOCK_BOSS_URL: 'http://127.0.0.1:5180',
        GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE: '/tmp/mock-boss.json'
      }
    })

    expect(res).toEqual({ runRecordId: undefined })
    expect(createDaemonClient).not.toHaveBeenCalled()
    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )!
    const payload = startWorkerCall[0] as { args: string[]; env: Record<string, string> }
    expect(payload.args).toEqual(['--mode=auto-chat', '--run-record-id=0'])
    expect(payload.env.GEEKGEEKRUN_DRY_RUN).toBe('1')
    expect(payload.env.GEEKGEEKRUN_MOCK_BOSS_URL).toBe('http://127.0.0.1:5180')
    expect(payload.env.GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE).toBe('/tmp/mock-boss.json')
  })

  it('锁文件缺失（守护进程未启动）时兜底 run-record-id=0 且不创建客户端', async () => {
    process.env.NODE_ENV = 'production'
    readDaemonEndpoint.mockReturnValue(null)
    const res = await runCommon({ mode: 'auto-chat' })
    expect(res).toEqual({ runRecordId: undefined })
    expect(createDaemonClient).not.toHaveBeenCalled()
    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )!
    expect((startWorkerCall[0] as { args: string[] }).args).toEqual([
      '--mode=auto-chat',
      '--run-record-id=0'
    ])
  })
})
