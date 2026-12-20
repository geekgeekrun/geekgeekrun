import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { UI_ASSISTANT_MODES } from '@geekgeekrun/protocol/ui-modes.mjs'
import { isHeadlessMode, applyDockPolicy, type DockApp } from './dock-visibility'

/**
 * macOS 上无界面的进程不该在 Dock 里冒图标；一旦建了窗口，才显示，窗口都关了再藏起来。
 *
 * 「怎么藏、藏多快」是在真实 Electron + `lsappinfo` 上实测的（见 dock-visibility.ts 头注释的表），
 * 单测不依赖 Electron，只钉本模块自己的判定与时序。
 */

/** 守护进程注入的、**没有界面**的 mode（取自 `main/index.ts` 的 switch） */
const HEADLESS = [
  'geekAutoStartWithBossMain',
  'readNoReplyAutoReminderMain',
  'launchDaemon',
  'launchBossZhipinLoginPageWithPreloadExtension',
  'launchBossSite',
  'downloadDependenciesForInit',
  'geekAutoStartWithBoss',
  'readNoReplyAutoReminder'
]

describe('isHeadlessMode', () => {
  it.each(HEADLESS)('无界面：%s', (mode) => {
    expect(isHeadlessMode(mode)).toBe(true)
  })

  it('没有 --mode（设置主窗口）有界面', () => {
    expect(isHeadlessMode(null)).toBe(false)
  })

  it.each([...UI_ASSISTANT_MODES])('界面模式：%s 有界面', (mode) => {
    expect(isHeadlessMode(mode)).toBe(false)
  })

  it('判据取自 protocol 的界面模式清单——新增一个无界面 mode 自动被藏起来，无需再登记', () => {
    expect(isHeadlessMode('someBrandNewBackgroundTask')).toBe(true)
  })
})

function fakeApp(withDock = true) {
  const emitter = new EventEmitter()
  const calls: string[] = []
  const dock = {
    hide: vi.fn(() => {
      calls.push('hide')
    }),
    show: vi.fn(async () => {
      calls.push('show')
    })
  }
  const app: DockApp = {
    dock: withDock ? dock : undefined,
    on: (event, listener) => emitter.on(event, listener)
  }
  const makeWindow = () => {
    const w = new EventEmitter()
    return { once: (e: 'closed', l: () => void) => w.once(e, l), close: () => w.emit('closed') }
  }
  return { app, emitter, dock, calls, makeWindow }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('applyDockPolicy', () => {
  it('**无界面进程（macOS）：启动即隐藏图标**', () => {
    const t = fakeApp()
    const applied = applyDockPolicy({
      app: t.app,
      argv: ['/path/Electron', '--mode=launchDaemon'],
      countWindows: () => 0,
      platform: 'darwin'
    })
    expect(applied).toBe(true)
    expect(t.dock.hide).toHaveBeenCalledOnce()
    expect(t.dock.show).not.toHaveBeenCalled()
  })

  it.each([
    ['设置主窗口（无 --mode）', ['/path/Electron']],
    ['浏览器助手', ['/path/Electron', '--mode=browserAssistant']],
    ['消息框', ['/path/Electron', '--mode=messageBox']]
  ])('有界面的进程不处理：%s', (_name, argv) => {
    const t = fakeApp()
    expect(
      applyDockPolicy({ app: t.app, argv, countWindows: () => 0, platform: 'darwin' })
    ).toBe(false)
    expect(t.dock.hide).not.toHaveBeenCalled()
    expect(t.emitter.eventNames()).toEqual([])
  })

  it.each(['win32', 'linux'] as const)('%s 上什么都不做（Dock 是 macOS 的概念）', (platform) => {
    const t = fakeApp()
    expect(
      applyDockPolicy({
        app: t.app,
        argv: ['/path/Electron', '--mode=launchDaemon'],
        countWindows: () => 0,
        platform
      })
    ).toBe(false)
    expect(t.dock.hide).not.toHaveBeenCalled()
  })

  describe('无界面进程一旦建了窗口', () => {
    function setup() {
      const t = fakeApp()
      let windows = 0
      applyDockPolicy({
        app: t.app,
        argv: ['/path/Electron', '--mode=launchBossSite'],
        countWindows: () => windows,
        platform: 'darwin'
      })
      const open = () => {
        windows++
        const w = t.makeWindow()
        t.emitter.emit('browser-window-created', {}, w)
        return {
          close: () => {
            windows--
            w.close()
          }
        }
      }
      return { ...t, open }
    }

    it('**创建窗口时显示图标**', async () => {
      const t = setup()
      t.open()
      await flush()
      expect(t.calls).toEqual(['hide', 'show'])
    })

    it('**最后一个窗口关闭后再藏起来**', async () => {
      const t = setup()
      const w = t.open()
      await flush()
      w.close()
      expect(t.calls).toEqual(['hide', 'show', 'hide'])
    })

    it('还有别的窗口开着时，关掉其中一个不藏', async () => {
      const t = setup()
      const a = t.open()
      t.open()
      await flush()
      a.close()
      expect(t.calls.filter((c) => c === 'hide')).toHaveLength(1) // 仅启动时那一次
    })

    it('显示失败不抛、不影响窗口', async () => {
      const t = setup()
      t.dock.show.mockRejectedValueOnce(new Error('boom'))
      expect(() => t.open()).not.toThrow()
      await flush()
    })
  })

  it('没有 app.dock（非 macOS 的 Electron 构建）不抛', () => {
    const t = fakeApp(false)
    expect(() =>
      applyDockPolicy({
        app: t.app,
        argv: ['/path/Electron', '--mode=launchDaemon'],
        countWindows: () => 0,
        platform: 'darwin'
      })
    ).not.toThrow()
  })
})

/**
 * 越晚藏，图标闪得越久（实测：脚本最顶部约 65–95ms，`ready` 之后约 130ms）。
 * 入口里静态 import 在打包后按书写顺序执行，所以它必须排在重模块之前。
 */
describe('入口里的位置', () => {
  const entry = fs.readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8')

  it('hide-dock-if-headless 是入口的前几个 import 之一，且在任何带实质依赖的 import 之前', () => {
    const importLines = entry
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('import '))
    const dockAt = importLines.findIndex((l) => l.includes('hide-dock-if-headless'))
    const firstHeavyAt = importLines.findIndex((l) => /\bfrom\b/.test(l))
    expect(dockAt, '入口里应当 import 它').toBeGreaterThanOrEqual(0)
    expect(dockAt, '它必须排在第一个「有实质依赖」的 import 之前').toBeLessThan(firstHeavyAt)
  })

  it('入口里不再零散地调 app.dock?.hide()——统一由该模块处置', () => {
    expect(entry).not.toMatch(/app\.dock/)
  })
})
