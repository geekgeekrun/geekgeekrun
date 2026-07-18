import { describe, it, expect, vi } from 'vitest'

// commands/index.ts 仅 `import { BrowserWindow } from 'electron'` 用作类型，
// openDevTools 只调用 win.webContents.openDevTools()，可用替身注入。
vi.mock('electron', () => ({ BrowserWindow: class {} }))

import { openDevTools } from './index'

describe('openDevTools', () => {
  it('调用传入 win 的 webContents.openDevTools()', () => {
    const openDevToolsSpy = vi.fn()
    const win = { webContents: { openDevTools: openDevToolsSpy } }
    // 运行时只依赖 win.webContents.openDevTools，故用鸭子类型替身
    openDevTools(win as never)
    expect(openDevToolsSpy).toHaveBeenCalledTimes(1)
    expect(openDevToolsSpy).toHaveBeenCalledWith()
  })
})
