import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 简历维护窗口的 IPC。
 *
 * 守住三件事：
 * 1. 读取通道与窗口生命周期解耦（「已读不回」页挂载时就要读默认简历）；
 * 2. 读取一律取默认简历，文件损坏时返回 null 而不是抛错；
 * 3. 关闭由主进程拦截，渲染层确认后才真正关窗（未保存守卫）。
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

const browserWindowMock = vi.hoisted(() => ({ windows: [] as unknown[] }))
vi.mock('electron', () => ({
  ipcMain: ipcMainMock,
  app: { on: vi.fn() },
  BrowserWindow: { getAllWindows: () => browserWindowMock.windows }
}))

const libraryMock = vi.hoisted(() => ({
  readFirstResume: vi.fn(),
  readResumeFileSafe: vi.fn(),
  saveEntry: vi.fn(),
  saveAll: vi.fn(),
  deleteResume: vi.fn(),
  renameResume: vi.fn(),
  readEnabledResumes: vi.fn(),
  setResumeEnabled: vi.fn()
}))
vi.mock('./library', () => ({
  ...libraryMock,
  ResumeFileCorruptError: class ResumeFileCorruptError extends Error {}
}))

import { registerResumeEditorFetchIpc, registerResumeEditorIpc } from './ipc'
import { ResumeFileCorruptError } from './library'

const FETCH = 'fetch-resume-content'
const LIST = 'resume-library:list'
const SAVE_ENTRY = 'resume-library:save-entry'
const SAVE_ALL = 'resume-library:save-all'
const DELETE = 'resume-library:delete'
const CONFIRM_CLOSE = 'resume-editor:confirm-close'
const REQUEST_CLOSE = 'resume-editor:request-close'

function fakeWindow() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  return {
    on: vi.fn((ch: string, fn: (...args: unknown[]) => void) => {
      const list = listeners.get(ch) ?? []
      list.push(fn)
      listeners.set(ch, list)
    }),
    off: vi.fn((ch: string, fn: (...args: unknown[]) => void) => {
      listeners.set(
        ch,
        (listeners.get(ch) ?? []).filter((item) => item !== fn)
      )
    }),
    close: vi.fn(),
    isDestroyed: vi.fn(() => false),
    webContents: { isDestroyed: vi.fn(() => false), send: vi.fn() },
    emit(ch: string, ...args: unknown[]) {
      for (const fn of listeners.get(ch) ?? []) fn(...args)
    }
  }
}

async function callHandler(ch: string, ...args: unknown[]) {
  const handler = state.handlers.get(ch) as (...a: unknown[]) => Promise<unknown>
  return handler(...args)
}

const defaultEntry = {
  id: 'rs_1',
  alias: '前端-杭州',
  content: { expectJob: '前端工程师' }
}

beforeEach(() => {
  state.handlers.clear()
  state.listeners.clear()
  browserWindowMock.windows = []
  vi.clearAllMocks()
  Object.values(libraryMock).forEach((fn) => fn.mockReset())
})

describe('简历读取通道与窗口生命周期解耦', () => {
  it('fetch-resume-content 返回首份简历的 content（保持旧契约）', async () => {
    libraryMock.readFirstResume.mockReturnValue(defaultEntry)
    registerResumeEditorFetchIpc()
    await expect(callHandler(FETCH)).resolves.toEqual({ expectJob: '前端工程师' })
  })

  it('没有简历时返回 null', async () => {
    libraryMock.readFirstResume.mockReturnValue(null)
    registerResumeEditorFetchIpc()
    await expect(callHandler(FETCH)).resolves.toBeNull()
  })

  it('文件损坏时返回 null，不抛出', async () => {
    libraryMock.readFirstResume.mockImplementation(() => {
      throw new ResumeFileCorruptError('bad json')
    })
    registerResumeEditorFetchIpc()
    await expect(callHandler(FETCH)).resolves.toBeNull()
  })

  it('enabled-summary 返回启用简历数量、别名与第一份启用简历的期望职位', async () => {
    libraryMock.readEnabledResumes.mockReturnValue([
      {
        id: 'a',
        alias: 'A',
        enabled: true,
        content: {
          expectJob: '前端',
          geekWorkExpList: [{ company: 'ACME' }],
          geekProjExpList: [{ name: '项目 A' }]
        }
      },
      { id: 'b', alias: 'B', enabled: true, content: {} }
    ])
    registerResumeEditorFetchIpc()
    await expect(callHandler('resume-library:enabled-summary')).resolves.toEqual({
      count: 2,
      aliases: ['A', 'B'],
      hasValid: true,
      expectJob: '前端'
    })
  })

  it('enabled-summary 文件损坏时返回空摘要', async () => {
    libraryMock.readEnabledResumes.mockImplementation(() => {
      throw new ResumeFileCorruptError('bad json')
    })
    registerResumeEditorFetchIpc()
    await expect(callHandler('resume-library:enabled-summary')).resolves.toEqual({
      count: 0,
      aliases: [],
      hasValid: false,
      expectJob: ''
    })
  })

  it('重复注册幂等，不抛「已注册」也不叠加', () => {
    expect(() => {
      registerResumeEditorFetchIpc()
      registerResumeEditorFetchIpc()
    }).not.toThrow()
    expect(state.handlers.has(FETCH)).toBe(true)
  })
})

describe('简历库 CRUD 通道', () => {
  it('list 读取整库', async () => {
    libraryMock.readResumeFileSafe.mockReturnValue([defaultEntry])
    registerResumeEditorIpc(fakeWindow() as never)
    await expect(callHandler(LIST)).resolves.toEqual([defaultEntry])
  })

  it('save-entry 只写单条', async () => {
    libraryMock.saveEntry.mockResolvedValue([defaultEntry])
    registerResumeEditorIpc(fakeWindow() as never)
    await callHandler(SAVE_ENTRY, null, defaultEntry)
    expect(libraryMock.saveEntry).toHaveBeenCalledWith(defaultEntry)
  })

  it('save-entry / save-all / delete / rename / set-enabled 转发到库函数并广播更新', async () => {
    const win = fakeWindow()
    browserWindowMock.windows = [win]
    libraryMock.saveEntry.mockResolvedValue([defaultEntry])
    libraryMock.saveAll.mockResolvedValue([])
    libraryMock.deleteResume.mockResolvedValue([])
    libraryMock.renameResume.mockResolvedValue([])
    libraryMock.setResumeEnabled.mockResolvedValue([])
    registerResumeEditorIpc(win as never)
    await callHandler(SAVE_ENTRY, null, defaultEntry)
    await callHandler(SAVE_ALL, null, [defaultEntry])
    await callHandler(DELETE, null, 'rs_1')
    await callHandler('resume-library:rename', null, { id: 'rs_1', alias: '新别名' })
    await callHandler('resume-library:set-enabled', null, { id: 'rs_1', enabled: false })
    expect(libraryMock.saveEntry).toHaveBeenCalledWith(defaultEntry)
    expect(libraryMock.saveAll).toHaveBeenCalledWith([defaultEntry])
    expect(libraryMock.deleteResume).toHaveBeenCalledWith('rs_1')
    expect(libraryMock.renameResume).toHaveBeenCalledWith('rs_1', '新别名')
    expect(libraryMock.setResumeEnabled).toHaveBeenCalledWith('rs_1', false)
    expect(
      win.webContents.send.mock.calls.filter(([ch]) => ch === 'resume-library:updated')
    ).toHaveLength(5)
  })

  it('unregister 摘除窗口级通道，但保留进程级读取通道', () => {
    const unregister = registerResumeEditorIpc(fakeWindow() as never)
    unregister()
    expect(state.handlers.has(LIST)).toBe(false)
    expect(state.handlers.has(SAVE_ENTRY)).toBe(false)
    expect(state.handlers.has(FETCH), 'fetch 是进程级通道，不应随窗口摘除').toBe(true)
  })
})

describe('未保存关闭守卫', () => {
  it('窗口关闭时阻止并请求渲染层确认', () => {
    const win = fakeWindow()
    registerResumeEditorIpc(win as never)
    const event = { preventDefault: vi.fn() }
    win.emit('close', event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(win.webContents.send).toHaveBeenCalledWith(REQUEST_CLOSE)
  })

  it('确认关闭后不再拦截', async () => {
    const win = fakeWindow()
    registerResumeEditorIpc(win as never)
    await callHandler(CONFIRM_CLOSE)
    expect(win.close).toHaveBeenCalledOnce()
    const event = { preventDefault: vi.fn() }
    win.emit('close', event)
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('渲染进程已销毁时直接放行', () => {
    const win = fakeWindow()
    win.webContents.isDestroyed.mockReturnValue(true)
    registerResumeEditorIpc(win as never)
    const event = { preventDefault: vi.fn() }
    win.emit('close', event)
    expect(event.preventDefault).not.toHaveBeenCalled()
  })
})
