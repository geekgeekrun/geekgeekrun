import { describe, it, expect, vi, beforeEach } from 'vitest'

// —— 假窗口：close() 时同步触发 'closed' 监听，模拟 Electron BrowserWindow 生命周期 ——
function makeFakeWindow() {
  const on: Record<string, Array<() => void>> = {}
  const win = {
    on(evt: string, fn: () => void) {
      ;(on[evt] ||= []).push(fn)
    },
    once(evt: string, fn: () => void) {
      ;(on[evt] ||= []).push(fn)
    },
    close: vi.fn(() => {
      for (const fn of on['closed'] ?? []) fn()
    })
  }
  return win
}

const ipcOnce = new Map<string, (...a: unknown[]) => void>()
const ipcMainMock = vi.hoisted(() => ({
  once: vi.fn(),
  off: vi.fn()
}))
vi.mock('electron', () => ({ ipcMain: ipcMainMock }))

const createCommonJobConditionConfigWindow = vi.hoisted(() => vi.fn())
vi.mock('../window/commonJobConditionConfigWindow', () => ({
  createCommonJobConditionConfigWindow
}))
vi.mock('../window/mainWindow', () => ({ mainWindow: {} }))

import { waitForCommonJobConditionDone } from './common-job-condition'

beforeEach(() => {
  ipcOnce.clear()
  ipcMainMock.once.mockReset().mockImplementation((ch: string, fn: (...a: unknown[]) => void) => {
    ipcOnce.set(ch, fn)
  })
  ipcMainMock.off.mockReset().mockImplementation((ch: string) => ipcOnce.delete(ch))
  createCommonJobConditionConfigWindow.mockReset().mockImplementation(() => makeFakeWindow())
})

describe('waitForCommonJobConditionDone', () => {
  it('用 mainWindow 作父、以 modal 弹窗方式创建配置窗口', () => {
    waitForCommonJobConditionDone()
    expect(createCommonJobConditionConfigWindow).toHaveBeenCalledWith({
      parent: {},
      modal: true,
      show: true
    })
  })

  it('收到 config-done 事件后关闭窗口并 resolve(true)，同时反注册监听', async () => {
    const p = waitForCommonJobConditionDone()
    const win = createCommonJobConditionConfigWindow.mock.results[0].value
    // 模拟渲染进程回传完成事件
    ipcOnce.get('common-job-condition-config-done')!()
    await expect(p).resolves.toBe(true)
    expect(win.close).toHaveBeenCalled()
    expect(ipcMainMock.off).toHaveBeenCalledWith(
      'common-job-condition-config-done',
      expect.any(Function)
    )
  })

  it('未完成即关闭窗口 → reject(USER_CANCELLED)', async () => {
    const p = waitForCommonJobConditionDone()
    const win = createCommonJobConditionConfigWindow.mock.results[0].value
    // 用户直接关窗，未触发 config-done
    win.close()
    await expect(p).rejects.toThrow('USER_CANCELLED')
  })
})
