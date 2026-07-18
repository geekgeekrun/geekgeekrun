import { describe, it, expect, vi, beforeEach } from 'vitest'

// —— 假窗口：close() 时同步触发 'closed' once 监听 ——
const closedListeners: Array<() => void> = []
const fakeWindow = vi.hoisted(() => ({ closedListeners: [] as Array<() => void> })) as {
  closedListeners: Array<() => void>
  once: (evt: string, fn: () => void) => void
  close: ReturnType<typeof vi.fn>
}
fakeWindow.closedListeners = closedListeners
fakeWindow.once = (evt: string, fn: () => void) => {
  if (evt === 'closed') closedListeners.push(fn)
}
fakeWindow.close = vi.fn(() => {
  for (const fn of closedListeners.splice(0)) fn()
})

const ipcOnce = new Map<string, (...a: unknown[]) => void>()
const ipcMainMock = vi.hoisted(() => ({ once: vi.fn(), off: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: ipcMainMock }))

const createBrowserAssistantWindow = vi.hoisted(() => vi.fn())
vi.mock('../window/browserAssistantWindow', () => ({
  createBrowserAssistantWindow,
  browserAssistantWindow: fakeWindow
}))

import { configWithBrowserAssistant } from './config-with-browser-assistant'

beforeEach(() => {
  closedListeners.length = 0
  ipcOnce.clear()
  ipcMainMock.once.mockReset().mockImplementation((ch: string, fn: (...a: unknown[]) => void) => {
    ipcOnce.set(ch, fn)
  })
  ipcMainMock.off.mockReset().mockImplementation((ch: string) => ipcOnce.delete(ch))
  createBrowserAssistantWindow.mockReset()
  fakeWindow.close.mockClear()
})

describe('configWithBrowserAssistant', () => {
  it('透传 windowOption 与 autoFind 创建浏览器助手窗口', () => {
    configWithBrowserAssistant({ windowOption: { x: 1 }, autoFind: true })
    expect(createBrowserAssistantWindow).toHaveBeenCalledWith({ x: 1 }, { autoFind: true })
  })

  it('收到 browser-config-saved 后关闭窗口并 resolve(true)，并反注册监听', async () => {
    const p = configWithBrowserAssistant({})
    ipcOnce.get('browser-config-saved')!()
    await expect(p).resolves.toBe(true)
    expect(fakeWindow.close).toHaveBeenCalled()
    expect(ipcMainMock.off).toHaveBeenCalledWith('browser-config-saved', expect.any(Function))
  })

  it('未保存即关闭 → reject(USER_CANCELLED_CONFIG_BROWSER)', async () => {
    const p = configWithBrowserAssistant({})
    fakeWindow.close()
    await expect(p).rejects.toThrow('USER_CANCELLED_CONFIG_BROWSER')
  })
})
