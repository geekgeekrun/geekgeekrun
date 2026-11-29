import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 简历编辑器的 IPC 注册。
 *
 * 回归背景：「已读不回」页在挂载时就要 invoke `fetch-resume-content`，而该通道
 * 原先只在简历编辑器窗口创建时注册、窗口 `closed` 时摘除——于是从未打开过编辑器
 * 的用户一进该页就得到 `No handler registered for 'fetch-resume-content'`。
 * 这里守住两点：通道与窗口生命周期解耦；编辑器关闭后它仍然在。
 */

const state = vi.hoisted(() => ({
  handlers: new Map<string, unknown>(),
  listeners: new Map<string, Array<(...a: unknown[]) => void>>()
}))

const ipcMainMock = vi.hoisted(() => ({
  handle: vi.fn((ch: string, fn: unknown) => {
    if (state.handlers.has(ch)) {
      throw new Error(`Attempted to register a second handler for '${ch}'`)
    }
    state.handlers.set(ch, fn)
  }),
  removeHandler: vi.fn((ch: string) => {
    state.handlers.delete(ch)
  }),
  on: vi.fn((ch: string, fn: (...a: unknown[]) => void) => {
    const list = state.listeners.get(ch) ?? []
    list.push(fn)
    state.listeners.set(ch, list)
  }),
  off: vi.fn((ch: string, fn: (...a: unknown[]) => void) => {
    const list = (state.listeners.get(ch) ?? []).filter((f) => f !== fn)
    state.listeners.set(ch, list)
  }),
  removeAllListeners: vi.fn((ch: string) => {
    state.listeners.set(ch, [])
  })
}))

vi.mock('electron', () => ({ ipcMain: ipcMainMock }))

const readConfigFile = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  readConfigFile
}))

const writeConfig = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../config-store', () => ({ writeConfig }))

import {
  registerResumeEditorFetchIpc,
  registerResumeEditorIpc,
  unregisterResumeEditorIpc
} from './ipc'

const FETCH = 'fetch-resume-content'
const SAVE = 'save-resume-content'
const CLOSE = 'close-resume-editor'

function fakeWindow() {
  return { close: vi.fn() } as never
}

async function callHandler(ch: string, ...args: unknown[]) {
  const handler = state.handlers.get(ch) as (...a: unknown[]) => Promise<unknown>
  return handler(...args)
}

beforeEach(() => {
  state.handlers.clear()
  state.listeners.clear()
  vi.clearAllMocks()
  readConfigFile.mockReset()
})

describe('fetch-resume-content 与窗口生命周期解耦', () => {
  it('注册后能读到 resumes.json 第一条的 content', async () => {
    readConfigFile.mockReturnValue([{ name: '默认简历', content: { expectJob: '前端工程师' } }])
    registerResumeEditorFetchIpc()
    await expect(callHandler(FETCH)).resolves.toEqual({ expectJob: '前端工程师' })
    expect(readConfigFile).toHaveBeenCalledWith('resumes.json')
  })

  it('简历文件为空时返回 null', async () => {
    readConfigFile.mockReturnValue(undefined)
    registerResumeEditorFetchIpc()
    await expect(callHandler(FETCH)).resolves.toBeNull()
  })

  it('重复注册幂等，不抛「已注册」也不叠加', () => {
    expect(() => {
      registerResumeEditorFetchIpc()
      registerResumeEditorFetchIpc()
    }).not.toThrow()
    expect(state.handlers.has(FETCH)).toBe(true)
  })

  it('独立模式：registerResumeEditorIpc 顺带注册 fetch（没有 initIpc 也能读）', () => {
    registerResumeEditorIpc(fakeWindow(), {})
    expect(state.handlers.has(FETCH)).toBe(true)
  })

  it('**编辑器窗口关闭后 fetch 仍在**（回归：再进「已读不回」页不能报无 handler）', () => {
    const unregister = registerResumeEditorIpc(fakeWindow(), {})
    unregister()
    expect(state.handlers.has(SAVE)).toBe(false)
    expect((state.listeners.get(CLOSE) ?? []).length).toBe(0)
    expect(state.handlers.has(FETCH), 'fetch 是进程级通道，不应随窗口摘除').toBe(true)
  })

  it('便捷 unregisterResumeEditorIpc 同样保留 fetch', () => {
    registerResumeEditorIpc(fakeWindow(), {})
    unregisterResumeEditorIpc()
    expect(state.handlers.has(SAVE)).toBe(false)
    expect(state.handlers.has(FETCH)).toBe(true)
  })
})

describe('save-resume-content', () => {
  it('保存写 config、回调 onSaved 并关窗', async () => {
    const win = fakeWindow()
    const onSaved = vi.fn()
    registerResumeEditorIpc(win, { onSaved })

    await callHandler(SAVE, null, { expectJob: '前端工程师' })

    expect(writeConfig).toHaveBeenCalledWith('resumes.json', [
      expect.objectContaining({ name: '默认简历', content: { expectJob: '前端工程师' } })
    ])
    expect(onSaved).toHaveBeenCalledOnce()
    expect((win as unknown as { close: () => void }).close).toHaveBeenCalledOnce()
  })
})
