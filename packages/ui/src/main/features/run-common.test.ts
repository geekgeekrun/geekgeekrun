import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// —— daemon 连接替身：sendToDaemon 按 payload.type 返回不同结果 ——
const sendToDaemon = vi.hoisted(() => vi.fn())
const daemonOn = vi.hoisted(() => vi.fn())
vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({
  sendToDaemon,
  daemonEE: { on: daemonOn }
}))

const saveAndGetCurrentRunRecord = vi.hoisted(() => vi.fn())
vi.mock('../flow/OPEN_SETTING_WINDOW/utils/db', () => ({ saveAndGetCurrentRunRecord }))

// relaunch-args 内部依赖 electron（node 测试环境没有），且是 dev/prod 入口参数的唯一来源，
// 直接替身：默认返回空数组（生产模式），dev 用例里再覆盖为绝对入口路径。
const getReLaunchEntryArgs = vi.hoisted(() => vi.fn<[], string[]>(() => []))
vi.mock('../utils/relaunch-args', () => ({ getReLaunchEntryArgs }))

import { runCommon } from './run-common'
import { AUTO_CHAT_ERROR_EXIT_CODE } from '../../common/enums/auto-start-chat'

const origArgv = process.argv
const origNodeEnv = process.env.NODE_ENV

beforeEach(() => {
  sendToDaemon.mockReset()
  daemonOn.mockReset()
  saveAndGetCurrentRunRecord.mockReset()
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
    expect(saveAndGetCurrentRunRecord).not.toHaveBeenCalled()
    const startWorkerCall = sendToDaemon.mock.calls.find(
      ([p]) => (p as { type: string }).type === 'start-worker'
    )
    expect(startWorkerCall).toBeUndefined()
  })
})

describe('runCommon —— 新任务编排', () => {
  beforeEach(() => {
    sendToDaemon.mockImplementation(async (payload: { type: string }) => {
      if (payload.type === 'get-status') return { workers: [] }
      return undefined
    })
    saveAndGetCurrentRunRecord.mockResolvedValue({ data: { id: 7 } })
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
    // 注入的是一个集合（守护侧解析成 Set），顺序不构成契约——自 P0 起该列表由
    // 退出原因注册表派生，派生顺序与此前手写顺序不同，故此处按集合比对。
    expect(payload.env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE.split(',').sort()).toEqual(
      [
        AUTO_CHAT_ERROR_EXIT_CODE.PUPPETEER_IS_NOT_EXECUTABLE,
        AUTO_CHAT_ERROR_EXIT_CODE.LOGIN_STATUS_INVALID,
        AUTO_CHAT_ERROR_EXIT_CODE.LLM_UNAVAILABLE
      ]
        .map(String)
        .sort()
    )
    // 注册 worker-exited 监听
    expect(daemonOn).toHaveBeenCalledWith('message', expect.any(Function))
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
    saveAndGetCurrentRunRecord.mockResolvedValue({ data: null })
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
})
