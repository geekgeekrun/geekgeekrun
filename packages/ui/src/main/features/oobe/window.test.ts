import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class FakeWebContents {
    send = vi.fn()
    isDestroyed = () => false
  }

  class FakeWindow {
    static instances: FakeWindow[] = []
    webContents = new FakeWebContents()
    listeners: Record<string, Array<(payload?: any) => void>> = {}
    onceListeners: Record<string, Array<(payload?: any) => void>> = {}
    show = vi.fn()
    focus = vi.fn()
    loadURL = vi.fn()
    destroyed = false

    constructor() {
      FakeWindow.instances.push(this)
    }

    on(event: string, fn: (payload?: any) => void) {
      ;(this.listeners[event] ||= []).push(fn)
    }

    once(event: string, fn: (payload?: any) => void) {
      ;(this.onceListeners[event] ||= []).push(fn)
    }

    isDestroyed() {
      return this.destroyed
    }

    close() {
      const event = { preventDefault: vi.fn() }
      for (const fn of this.listeners.close || []) fn(event)
      if (event.preventDefault.mock.calls.length) return
      this.destroyed = true
      const cbs = this.onceListeners.closed || []
      this.onceListeners.closed = []
      for (const fn of cbs) fn()
    }
  }

  return {
    FakeWindow,
    handlers: new Map<string, Set<(...args: any[]) => void>>(),
    gtag: vi.fn(),
    flags: { agreement: true, cookie: false }
  }
})

vi.mock('electron', () => ({
  BrowserWindow: mocks.FakeWindow,
  ipcMain: {
    on: vi.fn((channel: string, fn: (...args: any[]) => void) => {
      if (!mocks.handlers.has(channel)) mocks.handlers.set(channel, new Set())
      mocks.handlers.get(channel)!.add(fn)
    }),
    off: vi.fn((channel: string, fn: (...args: any[]) => void) => {
      mocks.handlers.get(channel)?.delete(fn)
    })
  }
}))
vi.mock('../../utils/gtag', () => ({ default: mocks.gtag }))
vi.mock('../first-launch-flag', () => ({
  isFirstLaunchNoticeApproveFlagExist: vi.fn(() => mocks.flags.agreement)
}))
vi.mock('./state', () => ({
  hasValidBossCookie: vi.fn(() => mocks.flags.cookie)
}))
vi.mock('../modal-child/block-parent', () => ({
  blockParentForModalChild: vi.fn(() => () => undefined)
}))

import { getOobeLastScreenSnapshot, openOobeWindow } from './window'

function fireRenderer(channel: string, win: InstanceType<typeof mocks.FakeWindow>, ...args: any[]) {
  for (const fn of mocks.handlers.get(channel) || []) {
    fn({ sender: win.webContents }, ...args)
  }
}

beforeEach(() => {
  mocks.handlers.clear()
  mocks.FakeWindow.instances = []
  mocks.gtag.mockClear()
  mocks.flags.agreement = true
  mocks.flags.cookie = false
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('OOBE 窗口埋点', () => {
  it('新建窗口上报来源，并记录窗口关闭', async () => {
    const promise = openOobeWindow({ modal: false, source: 'startup' })
    const win = mocks.FakeWindow.instances[0]

    expect(mocks.gtag).toHaveBeenCalledWith('oobe_wizard_opened', {
      source: 'startup',
      has_agreed_agreement: true,
      has_valid_boss_cookie: false
    })

    win.close()
    await expect(promise).resolves.toEqual({ completed: false })
    expect(mocks.gtag).toHaveBeenCalledWith('oobe_window_closed', { completed: false })
  })

  it('点窗口关闭按钮时用同步的屏幕快照上报来源与步骤（忽略未知字段）', async () => {
    const promise = openOobeWindow({ modal: false, source: 'startup' })
    const win = mocks.FakeWindow.instances[0]

    fireRenderer('oobe:set-current-screen', win, {
      screen_key: 'filters.salary',
      step_key: 'filters',
      step_index: 6,
      sub_view: 'form',
      prompt: 'should-not-leak'
    })
    expect(getOobeLastScreenSnapshot()).toEqual({
      screen_key: 'filters.salary',
      step_key: 'filters',
      step_index: 6,
      sub_view: 'form'
    })

    win.close()
    await promise

    const closeCall = mocks.gtag.mock.calls.find(([name]) => name === 'oobe_close_clicked')
    expect(closeCall?.[1]).toEqual({
      source: 'window_close',
      screen_key: 'filters.salary',
      step_key: 'filters',
      step_index: 6,
      sub_view: 'form'
    })
    expect(closeCall?.[1]).not.toHaveProperty('prompt')
  })

  it('跳过向导关闭时埋点记为已完成，但不通知父窗口（不改写 completed 语义）', async () => {
    const promise = openOobeWindow({ modal: false, source: 'startup' })
    const win = mocks.FakeWindow.instances[0]
    fireRenderer('oobe:window-close', win, { completed: true })
    await expect(promise).resolves.toEqual({ completed: false })
    expect(mocks.gtag).toHaveBeenCalledWith('oobe_window_closed', { completed: true })
  })

  it('欢迎页拦截关闭按钮先请渲染层确认；正常完成后不重复上报 close_clicked', async () => {
    const promise = openOobeWindow({ modal: false, source: 'restart' })
    const win = mocks.FakeWindow.instances[0]
    fireRenderer('oobe:set-close-guard', win, true)

    win.close()
    expect(win.webContents.send).toHaveBeenCalledWith('oobe:close-requested')
    expect(mocks.gtag.mock.calls.filter(([name]) => name === 'oobe_close_clicked')).toHaveLength(1)

    fireRenderer('oobe:window-complete', win)
    await expect(promise).resolves.toEqual({ completed: true })
    expect(mocks.gtag.mock.calls.filter(([name]) => name === 'oobe_close_clicked')).toHaveLength(1)
    expect(mocks.gtag).toHaveBeenCalledWith('oobe_window_closed', { completed: true })
    expect(mocks.handlers.get('oobe:set-current-screen')?.size ?? 0).toBe(0)
  })
})
