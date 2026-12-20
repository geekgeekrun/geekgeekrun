import { afterEach, describe, expect, it } from 'vitest'
import {
  UnknownWorkerModeError,
  WorkerLaunchUnavailableError,
  resolveKnownWorkerLaunch
} from './known-worker.js'
import { UI_ENTRY_ARGS_ENV_KEY } from '@geekgeekrun/protocol/spawn-contract.mjs'

const saved = { ...process.env }

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in saved)) delete process.env[key]
  }
  Object.assign(process.env, saved)
})

describe('resolveKnownWorkerLaunch', () => {
  it('未知 worker 直接拒绝', () => {
    expect(() => resolveKnownWorkerLaunch('launchBossSite', {})).toThrow(UnknownWorkerModeError)
    expect(() => resolveKnownWorkerLaunch('rm -rf /', {})).toThrow(UnknownWorkerModeError)
  })

  it('没有界面入口参数时给出明确原因，而不是派生一个空 Electron', () => {
    expect(() => resolveKnownWorkerLaunch('geekAutoStartWithBossMain', {})).toThrow(
      WorkerLaunchUnavailableError
    )
    expect(() => resolveKnownWorkerLaunch('geekAutoStartWithBossMain', {})).toThrow(
      UI_ENTRY_ARGS_ENV_KEY
    )
  })

  it('按界面链路约定拼出 command/args（开发态带 app 路径）', () => {
    const launch = resolveKnownWorkerLaunch('geekAutoStartWithBossMain', {
      [UI_ENTRY_ARGS_ENV_KEY]: JSON.stringify(['/repo/packages/ui']),
      GEEKGEEKRUN_KNOWN_WORKER_COMMAND: '/fake/electron'
    })
    expect(launch.command).toBe('/fake/electron')
    expect(launch.args).toEqual(['/repo/packages/ui', '--mode=geekAutoStartWithBossMain'])
  })

  it('打包模式的空入口参数是合法值', () => {
    const launch = resolveKnownWorkerLaunch('readNoReplyAutoReminderMain', {
      [UI_ENTRY_ARGS_ENV_KEY]: '[]',
      GEEKGEEKRUN_KNOWN_WORKER_COMMAND: '/fake/electron'
    })
    expect(launch.args).toEqual(['--mode=readNoReplyAutoReminderMain'])
  })

  it('默认命令取 process.argv[0]（与 defaultRuntimeSpec 一致）', () => {
    const launch = resolveKnownWorkerLaunch('geekAutoStartWithBossMain', {
      [UI_ENTRY_ARGS_ENV_KEY]: '[]'
    })
    expect(launch.command).toBe(process.argv[0])
  })
})
