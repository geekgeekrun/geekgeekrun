import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 独立助手模式的进程级引导。
 *
 * 守的是一类反复出现的缺陷：**独立进程里没有设置窗流程，凡是设置窗顺带装配的东西
 * 都会缺**。公共 IPC 就是这么漏的——cookie 助手点「确定」时
 * `invoke('write-storage-file')` 无 handler 可用，await 一抛就没了下文。
 */

const state = vi.hoisted(() => ({
  handlers: new Set<string>(),
  listeners: new Set<string>(),
  appEvents: [] as string[]
}))

vi.mock('electron', () => ({
  app: {
    on: vi.fn((ev: string) => {
      state.appEvents.push(ev)
    }),
    quit: vi.fn(),
    getPath: vi.fn(() => '/tmp')
  },
  ipcMain: {
    handle: vi.fn((ch: string) => {
      if (state.handlers.has(ch)) {
        throw new Error(`Attempted to register a second handler for '${ch}'`)
      }
      state.handlers.add(ch)
    }),
    on: vi.fn((ch: string) => {
      state.listeners.add(ch)
    }),
    removeHandler: vi.fn((ch: string) => state.handlers.delete(ch)),
    off: vi.fn()
  },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openExternal: vi.fn() },
  BrowserWindow: { fromWebContents: vi.fn() }
}))

vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  ensureStorageFileExist: vi.fn(),
  writeStorageFile: vi.fn(),
  readStorageFile: vi.fn(),
  readConfigFile: vi.fn(() => ({})),
  configFileNameList: []
}))
vi.mock('../utils/gtag', () => ({ default: vi.fn() }))
vi.mock('../utils/autostart', () => ({
  getAutostart: vi.fn(() => ({ enabled: false, available: true, unavailableReason: null })),
  setAutostart: vi.fn()
}))

import { prepareStandaloneProcess, isStandaloneMode } from './standalone-bootstrap'
import { __resetPublicIpcForTest } from '../utils/initPublicIpc'

beforeEach(() => {
  state.handlers.clear()
  state.listeners.clear()
  state.appEvents.length = 0
  __resetPublicIpcForTest()
  vi.clearAllMocks()
})

describe('isStandaloneMode', () => {
  it.each(['cookieAssistant', 'browserAssistant', 'llmConfig', 'messageBox'])(
    '%s 是独立助手模式',
    (mode) => {
      expect(isStandaloneMode(mode)).toBe(true)
    }
  )

  it.each([undefined, '', 'launchDaemon', 'geekAutoStartWithBoss'])(
    '%s 不是',
    (mode) => {
      expect(isStandaloneMode(mode)).toBe(false)
    }
  )
})

describe('prepareStandaloneProcess', () => {
  it('非独立模式下什么都不做', () => {
    expect(prepareStandaloneProcess('launchDaemon')).toBe(false)
    expect(state.handlers.size).toBe(0)
    expect(state.appEvents).toEqual([])
  })

  it('挂上 window-all-closed 以免独立进程挂住不退', () => {
    prepareStandaloneProcess('cookieAssistant')
    expect(state.appEvents).toContain('window-all-closed')
  })

  // 下面三组是真正的回归断言：这些通道的缺失各自对应一处「点了没反应」
  it('**cookie 助手要的 storage 通道已注册**（点「确定」保存 Cookie 靠它）', () => {
    prepareStandaloneProcess('cookieAssistant')
    expect(state.handlers.has('write-storage-file')).toBe(true)
    expect(state.handlers.has('read-storage-file')).toBe(true)
  })

  it('**浏览器助手要的通道已注册**', () => {
    prepareStandaloneProcess('browserAssistant')
    for (const ch of ['check-executable-file', 'choose-file', 'get-os-platform']) {
      expect(state.handlers.has(ch), `${ch} 应已注册`).toBe(true)
    }
    for (const ch of ['open-external-link', 'send-feed-back-to-github-issue']) {
      expect(state.listeners.has(ch), `${ch} 应已注册`).toBe(true)
    }
  })

  it('**LLM 配置助手要的通道已注册**', () => {
    prepareStandaloneProcess('llmConfig')
    expect(state.handlers.has('fetch-config-file-content')).toBe(true)
    expect(state.listeners.has('update-window-size')).toBe(true)
  })

  it('公共 IPC 在进程内只注册一次——二次注册真实 ipcMain 会抛', () => {
    prepareStandaloneProcess('cookieAssistant')
    expect(() => prepareStandaloneProcess('cookieAssistant')).not.toThrow()
  })
})
