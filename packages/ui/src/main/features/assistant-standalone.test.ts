import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 六个助手的独立模式入口（`--mode=<name>` 的落点）。
 *
 * 此前**零覆盖**。它们不是纯装配：要解析命令行（开发/打包两种 argv 偏移）、
 * 要在 whenReady 之后才建窗、要挂跨进程 focus 的 stdin 监听；messageBox 还要
 * 从 `--param-file` 或 `--params-json` 里取参数并做类型收窄。
 */

const whenReadyResolvers: Array<() => void> = []
const appMock = vi.hoisted(() => ({
  whenReady: vi.fn(() => Promise.resolve()),
  quit: vi.fn(),
  on: vi.fn(),
  getAppPath: vi.fn(() => '/app')
}))
vi.mock('electron', () => ({ app: appMock, BrowserWindow: class {}, ipcMain: { handle: vi.fn(), on: vi.fn(), removeHandler: vi.fn(), removeAllListeners: vi.fn(), off: vi.fn(), handleOnce: vi.fn() } }))

const listenStdinFocus = vi.hoisted(() => vi.fn())
vi.mock('../utils/listen-stdin-focus', () => ({ listenStdinFocus }))

const createMessageBoxWindow = vi.hoisted(() => vi.fn())
vi.mock('./messageBox/window', () => ({
  createMessageBoxWindow,
  messageBoxWindow: { show: vi.fn(), focus: vi.fn() }
}))

const createLlmConfigWindow = vi.hoisted(() => vi.fn())
vi.mock('./llmConfig/window', () => ({
  createLlmConfigWindow,
  llmConfigWindow: { show: vi.fn(), focus: vi.fn() }
}))

import { runMessageBoxStandalone } from './messageBox/standalone'
import { runLlmConfigStandalone } from './llmConfig/standalone'

let prevArgv: string[]
let prevEnv: string | undefined
let tmpDir: string

beforeEach(() => {
  prevArgv = process.argv
  prevEnv = process.env.NODE_ENV
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-standalone-'))
  vi.clearAllMocks()
  whenReadyResolvers.length = 0
})

afterEach(() => {
  process.argv = prevArgv
  if (prevEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = prevEnv
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

/** 等 whenReady().then 里的异步 import 跑完 */
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('messageBox 独立模式', () => {
  it('从 --param-file 读参数', async () => {
    const file = path.join(tmpDir, 'p.json')
    fs.writeFileSync(file, JSON.stringify({ type: 'error', message: '炸了', detail: 'd' }))
    process.env.NODE_ENV = 'production'
    process.argv = ['electron', `--param-file=${file}`]

    runMessageBoxStandalone()
    await flush()

    expect(createMessageBoxWindow).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', message: '炸了', detail: 'd' })
    )
  })

  it('没有 --param-file 时退回 --params-json', async () => {
    process.env.NODE_ENV = 'production'
    process.argv = ['electron', `--params-json=${JSON.stringify({ message: '来自 json' })}`]

    runMessageBoxStandalone()
    await flush()

    expect(createMessageBoxWindow).toHaveBeenCalledWith(
      expect.objectContaining({ message: '来自 json' })
    )
  })

  it('两者都没有时用兜底参数，而不是崩掉', async () => {
    process.env.NODE_ENV = 'production'
    process.argv = ['electron']

    runMessageBoxStandalone()
    await flush()

    expect(createMessageBoxWindow).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.any(String) })
    )
  })

  it('buttons 不是数组时收窄为 undefined，不把脏值透传给窗口', async () => {
    process.env.NODE_ENV = 'production'
    process.argv = [
      'electron',
      `--params-json=${JSON.stringify({ message: 'x', buttons: 'not-an-array' })}`
    ]

    runMessageBoxStandalone()
    await flush()

    expect(createMessageBoxWindow).toHaveBeenCalledWith(
      expect.objectContaining({ buttons: undefined })
    )
  })

  it('挂上跨进程 focus 的 stdin 监听', async () => {
    process.env.NODE_ENV = 'production'
    process.argv = ['electron']
    runMessageBoxStandalone()
    await flush()
    expect(listenStdinFocus).toHaveBeenCalledOnce()
  })
})

describe('llmConfig 独立模式', () => {
  it('以 standalone 建窗并挂 stdin focus', async () => {
    process.env.NODE_ENV = 'production'
    process.argv = ['electron', '--mode=llmConfig']

    runLlmConfigStandalone()
    await flush()

    expect(createLlmConfigWindow).toHaveBeenCalledWith({ standalone: true })
    expect(listenStdinFocus).toHaveBeenCalledOnce()
  })

  it('开发模式下 argv 偏移不同（slice(2)），仍能正常建窗', async () => {
    process.env.NODE_ENV = 'development'
    process.argv = ['electron', '.', '--mode=llmConfig']

    runLlmConfigStandalone()
    await flush()

    expect(createLlmConfigWindow).toHaveBeenCalledWith({ standalone: true })
  })
})
