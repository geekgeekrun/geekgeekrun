import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 六个助手的 IPC 注册模块。
 *
 * 这些文件此前**零覆盖**——而它们不是纯装配：注册是幂等的（同一 mode 被重复拉起时
 * 不能叠加 handler）、unregister 要能真的摘干净、保存后要关窗。`d7b701e` 就专门修过
 * 一次这里的 ordering + 幂等问题，属于典型的「改对过一次、没有测试守着」。
 *
 * 用假的 ipcMain 记账：真实 Electron 起不来，但这里要验的是**注册/摘除的账对不对**，
 * 与真实 IPC 传输无关。
 */

// —— 假 ipcMain：记录 handler 与 listener 的增删 ——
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
  }),
  once: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: ipcMainMock,
  BrowserWindow: class {},
  app: { getPath: vi.fn(() => '/tmp'), whenReady: vi.fn(() => Promise.resolve()) },
  shell: { openExternal: vi.fn() }
}))

const writeConfigFile = vi.hoisted(() => vi.fn(async () => undefined))
const readConfigFile = vi.hoisted(() => vi.fn(() => ({})))
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  writeConfigFile,
  readConfigFile,
  readStorageFile: vi.fn(() => ({})),
  writeStorageFile: vi.fn(async () => undefined),
  ensureStorageFileExist: vi.fn(),
  ensureConfigFileExist: vi.fn()
}))

import { registerLlmConfigIpc, unregisterLlmConfigIpc } from './llmConfig/ipc'

function fakeWindow() {
  return { close: vi.fn(), webContents: { send: vi.fn() } } as never
}

const listenerCount = (ch: string) => (state.listeners.get(ch) ?? []).length

beforeEach(() => {
  state.handlers.clear()
  state.listeners.clear()
  vi.clearAllMocks()
})

describe('llmConfig 的 IPC 注册', () => {
  it('注册后 save / close 两个通道都在', () => {
    registerLlmConfigIpc(fakeWindow(), {})
    expect(state.handlers.has('save-llm-config')).toBe(true)
    expect(listenerCount('close-llm-config')).toBe(1)
  })

  it('重复注册是幂等的——不会叠加 listener，也不会因重复 handle 抛错', () => {
    registerLlmConfigIpc(fakeWindow(), {})
    // 真实 ipcMain 对同一通道二次 handle 会抛错，假替身照此行为
    expect(() => registerLlmConfigIpc(fakeWindow(), {})).not.toThrow()
    expect(listenerCount('close-llm-config'), '重复注册不应叠加 listener').toBe(1)
  })

  it('unregister 之后通道上不再有 handler / listener', () => {
    const off = registerLlmConfigIpc(fakeWindow(), {})
    off()
    expect(state.handlers.has('save-llm-config')).toBe(false)
    expect(listenerCount('close-llm-config')).toBe(0)
  })

  it('保存时写配置、回调 onSaved、并关窗', async () => {
    const win = fakeWindow()
    const onSaved = vi.fn()
    registerLlmConfigIpc(win, { onSaved })

    const handler = state.handlers.get('save-llm-config') as (
      e: unknown,
      v: unknown
    ) => Promise<void>
    await handler(null, { model: 'x' })

    expect(writeConfigFile).toHaveBeenCalledWith('llm.json', { model: 'x' })
    expect(onSaved).toHaveBeenCalledOnce()
    expect((win as unknown as { close: () => void }).close).toHaveBeenCalledOnce()
  })

  it('close 通道触发时关窗', () => {
    const win = fakeWindow()
    registerLlmConfigIpc(win, {})
    for (const fn of state.listeners.get('close-llm-config') ?? []) fn()
    expect((win as unknown as { close: () => void }).close).toHaveBeenCalledOnce()
  })

  it('便捷 unregisterLlmConfigIpc 同样摘干净', () => {
    registerLlmConfigIpc(fakeWindow(), {})
    unregisterLlmConfigIpc()
    expect(state.handlers.has('save-llm-config')).toBe(false)
    expect(listenerCount('close-llm-config')).toBe(0)
  })
})
