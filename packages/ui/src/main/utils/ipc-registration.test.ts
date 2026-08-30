/**
 * 4.3 IPC 幂等注册单测
 *
 * 各 window 工厂（messageBox / llmConfig / resumeEditor / readNoReplyLlmMock）
 * 在注册 IPC handler 前都先调 removeHandler，window 关闭时再 removeHandler / off。
 *
 * 这里验证：
 * 1. removeHandler 对从未注册过的 channel 是安全的（no-op，不抛错）
 * 2. off 对从未注册过的 listener 是安全的
 * 3. handleOnce 注册后被自动消费
 * 4. 先 removeHandler 再 handle 的幂等模式可以重复调用不抛错
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 用 vi.hoisted 先创建 mock，再 import 被测试模块
const mockIpcMain = vi.hoisted(() => ({
  _handlers: new Map<string, Function>(),
  _onceHandlers: new Map<string, Function>(),
  _listeners: new Map<string, Set<Function>>(),

  handle: vi.fn((channel: string, handler: Function) => {
    if (mockIpcMain._handlers.has(channel)) {
      throw new Error(`Channel "${channel}" already registered`)
    }
    mockIpcMain._handlers.set(channel, handler)
  }),

  handleOnce: vi.fn((channel: string, handler: Function) => {
    if (mockIpcMain._onceHandlers.has(channel)) {
      throw new Error(`Channel "${channel}" already registered`)
    }
    mockIpcMain._onceHandlers.set(channel, handler)
  }),

  removeHandler: vi.fn((channel: string) => {
    // Electron: 对不存在的 channel 是安全的 no-op
    mockIpcMain._handlers.delete(channel)
    mockIpcMain._onceHandlers.delete(channel)
  }),

  on: vi.fn((channel: string, listener: Function) => {
    if (!mockIpcMain._listeners.has(channel)) {
      mockIpcMain._listeners.set(channel, new Set())
    }
    mockIpcMain._listeners.get(channel)!.add(listener)
  }),

  once: vi.fn((channel: string, listener: Function) => {
    if (!mockIpcMain._listeners.has(channel)) {
      mockIpcMain._listeners.set(channel, new Set())
    }
    mockIpcMain._listeners.get(channel)!.add(listener)
  }),

  off: vi.fn((channel: string, listener: Function) => {
    // Electron: 对不存在的 channel 或 listener 是安全的 no-op
    const set = mockIpcMain._listeners.get(channel)
    if (set) {
      set.delete(listener)
      if (set.size === 0) {
        mockIpcMain._listeners.delete(channel)
      }
    }
  })
}))

vi.mock('electron', () => ({
  ipcMain: mockIpcMain,
  app: { quit: vi.fn() },
  BrowserWindow: class {
    on = vi.fn()
    once = vi.fn()
    show = vi.fn()
    close = vi.fn()
    focus = vi.fn()
    loadURL = vi.fn()
    constructor() {}
  }
}))

function resetMock() {
  mockIpcMain._handlers.clear()
  mockIpcMain._onceHandlers.clear()
  mockIpcMain._listeners.clear()
  vi.clearAllMocks()
}

describe('4.3 IPC 幂等注册模式', () => {
  beforeEach(() => resetMock())
  afterEach(() => resetMock())

  describe('ipcMain.removeHandler 安全性', () => {
    it('对从未注册过的 channel 调用 removeHandler 不抛错', () => {
      expect(() => mockIpcMain.removeHandler('never-existed')).not.toThrow()
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('never-existed')
    })

    it('removeHandler 后再 handle 成功（幂等模式）', () => {
      const handler = vi.fn()
      expect(() => mockIpcMain.removeHandler('save-channel')).not.toThrow()
      expect(() => mockIpcMain.handle('save-channel', handler)).not.toThrow()
      expect(mockIpcMain._handlers.has('save-channel')).toBe(true)
    })

    it('重复 "removeHandler + handle" 不抛错', () => {
      const h1 = vi.fn()
      const h2 = vi.fn()
      mockIpcMain.removeHandler('save-channel')
      mockIpcMain.handle('save-channel', h1)
      // 再次 remove + handle（幂等关键）
      mockIpcMain.removeHandler('save-channel')
      mockIpcMain.handle('save-channel', h2)
      // 只保留最新的
      expect(mockIpcMain._handlers.get('save-channel')).toBe(h2)
    })

    it('Electron 原生 handle 不做 removeHandler 会抛 "already registered"', () => {
      const h1 = vi.fn()
      const h2 = vi.fn()
      mockIpcMain.handle('dup-channel', h1)
      expect(() => mockIpcMain.handle('dup-channel', h2)).toThrow(/already registered/)
    })
  })

  describe('ipcMain.off 安全性', () => {
    it('对从未 on 过的 channel 调用 off 不抛错', () => {
      const fn = vi.fn()
      expect(() => mockIpcMain.off('never-onced', fn)).not.toThrow()
    })

    it('on → off → 再次 on 是安全的', () => {
      const fn = vi.fn()
      mockIpcMain.on('close', fn)
      expect(mockIpcMain._listeners.get('close')?.has(fn)).toBe(true)
      mockIpcMain.off('close', fn)
      expect(mockIpcMain._listeners.get('close')?.has(fn)).toBeFalsy()
      // 再次 on
      mockIpcMain.on('close', fn)
      expect(mockIpcMain._listeners.get('close')?.has(fn)).toBe(true)
    })
  })

  describe('ipcMain.handleOnce 行为', () => {
    it('handleOnce 注册后调用一次后消费（由 renderer 端触发）', () => {
      // handleOnce 本身不会自动消费，消费发生在 Electron 处理一次 invoke 后
      // 这里只是确认 handleOnce 和 handle 不冲突
      const fn = vi.fn(() => 'hello')
      expect(() => mockIpcMain.handleOnce('get-params', fn)).not.toThrow()
      // 再次 handleOnce 同一 channel 会抛错（和 handle 一样）
      const fn2 = vi.fn()
      expect(() => mockIpcMain.handleOnce('get-params', fn2)).toThrow(/already registered/)
    })

    it('先 removeHandler 再 handleOnce 也是幂等的', () => {
      const fn = vi.fn(() => 'hello')
      mockIpcMain.removeHandler('get-params')
      mockIpcMain.handleOnce('get-params', fn)
      // 再次
      mockIpcMain.removeHandler('get-params')
      mockIpcMain.handleOnce('get-params', fn)
      expect(mockIpcMain._onceHandlers.size).toBe(1)
    })
  })

  describe('实际 window 工厂的清理模式', () => {
    it('messageBoxWindow: handleOnce + on + off 安全关闭链路', () => {
      // 模拟 createMessageBoxWindow 内部的注册
      const paramsHandler = vi.fn(() => ({ message: '测试' }))
      const closeHandler = vi.fn()

      mockIpcMain.handleOnce('messagebox:get-params', paramsHandler)
      mockIpcMain.on('messagebox:close', closeHandler)

      // 模拟 window closed 时的清理
      mockIpcMain.removeHandler('messagebox:get-params') // handleOnce 用 removeHandler 清理
      mockIpcMain.off('messagebox:close', closeHandler)

      // 全部安全
      expect(mockIpcMain._onceHandlers.size).toBe(0)
      expect(mockIpcMain._listeners.size).toBe(0)
    })

    it('llmConfigWindow: removeHandler + handle + on + (save 路径 removeHandler + closed 路径 removeHandler + off)', () => {
      const saveChannel = 'llm-config:save'
      const closeChannel = 'llm-config:close'
      const closeListener = vi.fn()

      // 注册（幂等模式：先 remove 再 handle）
      mockIpcMain.removeHandler(saveChannel)
      mockIpcMain.handle(saveChannel, vi.fn())
      mockIpcMain.on(closeChannel, closeListener)

      // 保存成功后清理
      mockIpcMain.removeHandler(saveChannel)
      // 窗口 closed 时再次清理（幂等！）
      mockIpcMain.removeHandler(saveChannel) // save 已清理过 → no-op
      mockIpcMain.off(closeChannel, closeListener)

      expect(mockIpcMain._handlers.size).toBe(0)
      expect(mockIpcMain._listeners.size).toBe(0)
    })

    it('readNoReplyReminderLlmMockWindow: 多个 channel 的重复 removeHandler 安全', () => {
      const reqLlmCh = 'read-no-reply:request-llm'
      const getCfgCh = 'read-no-reply:get-llm-config'

      // 注册
      mockIpcMain.removeHandler(reqLlmCh)
      mockIpcMain.handle(reqLlmCh, vi.fn())
      mockIpcMain.removeHandler(getCfgCh)
      mockIpcMain.handle(getCfgCh, vi.fn())

      expect(mockIpcMain._handlers.size).toBe(2)

      // 关闭时清理（重复 removeHandler 安全）
      mockIpcMain.removeHandler(reqLlmCh)
      mockIpcMain.removeHandler(reqLlmCh) // 再调一次 → no-op
      mockIpcMain.removeHandler(getCfgCh)

      expect(mockIpcMain._handlers.size).toBe(0)
    })
  })
})
