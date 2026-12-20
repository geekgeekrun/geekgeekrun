import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 六个助手的 IPC 注册模块。
 *
 * 这些文件此前**零覆盖**——而它们不是纯装配：注册是幂等的（同一 mode 被重复拉起时
 * 不能叠加 handler）、unregister 要能真的摘干净、保存后要关窗。`4347e9e` 就专门修过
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
    // **与 Node EventEmitter 同样严格**：少传 listener 要抛。
    // 替身此前对 `off(ch)` 照单全收，比真货宽松——于是 cookieAssistant /
    // browserAssistant 里那四处 `ipcMain.off(channel)` 在单测里一路绿灯，
    // 到了真实 Electron 才抛 ERR_INVALID_ARG_TYPE、把整个注册流程打断。
    // 替身比真货宽松，等于测试在替被测代码打掩护。
    if (typeof fn !== 'function') {
      const err = new TypeError('The "listener" argument must be of type function')
      ;(err as NodeJS.ErrnoException).code = 'ERR_INVALID_ARG_TYPE'
      throw err
    }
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

vi.mock('../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history', () => ({
  getLastUsedAndAvailableBrowser: vi.fn(async () => ({ executablePath: '/fake/chrome' })),
  saveLastUsedAndAvailableBrowserInfo: vi.fn(async () => undefined)
}))
vi.mock('../flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable', () => ({
  getAnyAvailablePuppeteerExecutable: vi.fn(async () => '/fake/chrome'),
  resolveChromiumBrowser: vi.fn(async () => ({
    browser: 'Fake Chrome',
    executablePath: '/fake/chrome',
    engine: 'chromium',
    compatibility: 'user-specified'
  }))
}))
vi.mock('./open-browser-download-window', () => ({
  openBrowserDownloadWindow: vi.fn(async () => undefined)
}))
vi.mock('./config-with-browser-assistant', () => ({
  configWithBrowserAssistant: vi.fn(async () => undefined)
}))
const jsonStreamState = vi.hoisted(() => ({
  onData: null as null | ((raw: unknown) => void)
}))
vi.mock('JSONStream', () => ({
  parse: vi.fn(() => {
    const parser: { on: (ev: string, cb: (raw: unknown) => void) => unknown } = {
      on: (ev, cb) => {
        if (ev === 'data') jsonStreamState.onData = cb
        return parser
      }
    }
    return parser
  })
}))

const childState = vi.hoisted(() => ({ children: [] as any[] }))
vi.mock('node:child_process', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    spawn: vi.fn(() => {
      const child: any = new EventEmitter()
      child.kill = vi.fn()
      child.stdio = [null, null, null, { pipe: (dest: unknown) => dest }]
      childState.children.push(child)
      return child
    })
  }
})

import { registerLlmConfigIpc, unregisterLlmConfigIpc } from './llmConfig/ipc'
import { registerCookieAssistantIpc } from './cookieAssistant/ipc'
import { registerBrowserAssistantIpc } from './browserAssistant/ipc'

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
  it('注册后 save / test / close 三个通道都在', () => {
    registerLlmConfigIpc(fakeWindow(), {})
    expect(state.handlers.has('save-llm-config')).toBe(true)
    expect(state.handlers.has('llm-config:test')).toBe(true)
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
    expect(state.handlers.has('llm-config:test')).toBe(false)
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
    expect(state.handlers.has('llm-config:test')).toBe(false)
    expect(listenerCount('close-llm-config')).toBe(0)
  })
})

/**
 * cookieAssistant / browserAssistant 的注册此前**零覆盖**，于是一个必抛的
 * `ipcMain.off(channel)`（少传 listener）一直活着：窗口能正常显示（它在 loadURL
 * 之后才抛），但三个 handler 一个都没注册上，点「启动浏览器」毫无反应。
 * TypeScript 其实报了这条（TS2554 Expected 2 arguments, but got 1），
 * 但它落在类型棘轮的基线里，没人看见。
 */
describe('cookieAssistant 的 IPC 注册', () => {
  const CHANNELS = [
    'cookie-saved',
    'launch-bosszhipin-login-page-with-preload-extension',
    'kill-bosszhipin-login-page-with-preload-extension'
  ]

  it('注册**不抛**，三个通道都挂上了', () => {
    expect(() => registerCookieAssistantIpc(fakeWindow(), {})).not.toThrow()
    for (const ch of CHANNELS) {
      expect(listenerCount(ch), `${ch} 应有监听`).toBe(1)
    }
  })

  it('重复注册是幂等的——清掉自己上一次的，不叠加', () => {
    registerCookieAssistantIpc(fakeWindow(), {})
    registerCookieAssistantIpc(fakeWindow(), {})
    for (const ch of CHANNELS) {
      expect(listenerCount(ch), `${ch} 不应叠加`).toBe(1)
    }
  })

  it('**不误伤别人在 cookie-saved 上的监听**（登录流程的一次性 Promise 监听就在那里）', () => {
    const foreign = vi.fn()
    ipcMainMock.on('cookie-saved', foreign)
    registerCookieAssistantIpc(fakeWindow(), {})
    registerCookieAssistantIpc(fakeWindow(), {})
    expect(state.listeners.get('cookie-saved')).toContain(foreign)
  })

  it('unregister 之后三个通道都摘干净', () => {
    const reg = registerCookieAssistantIpc(fakeWindow(), {})
    reg.unregister()
    for (const ch of CHANNELS) {
      expect(listenerCount(ch), `${ch} 应已摘除`).toBe(0)
    }
  })

  it('get-options 返回 OOBE 需要的自动启动/自动保存开关', async () => {
    registerCookieAssistantIpc(fakeWindow(), {
      autoLaunch: true,
      autoSaveOnCookieCollected: true
    })
    const handler = state.handlers.get('cookie-assistant:get-options') as () => {
      autoLaunch: boolean
      autoSaveOnCookieCollected: boolean
    }
    expect(handler()).toEqual({ autoLaunch: true, autoSaveOnCookieCollected: true })
  })

  it('unregister 会摘掉 get-options handler', () => {
    const reg = registerCookieAssistantIpc(fakeWindow(), {})
    expect(state.handlers.has('cookie-assistant:get-options')).toBe(true)
    reg.unregister()
    expect(state.handlers.has('cookie-assistant:get-options')).toBe(false)
  })

  it('cookie-saved 触发后 getSaved() 为真（standalone 据此决定退出码）', () => {
    const reg = registerCookieAssistantIpc(fakeWindow(), {})
    expect(reg.getSaved()).toBe(false)
    for (const fn of state.listeners.get('cookie-saved') ?? []) fn()
    expect(reg.getSaved()).toBe(true)
  })

  it('**独立模式下保存后要关窗**——否则进程不退出，发起请求的任务永远挂着等', () => {
    const win = fakeWindow()
    registerCookieAssistantIpc(win, { standalone: true })
    for (const fn of state.listeners.get('cookie-saved') ?? []) fn()
    expect((win as unknown as { close: () => void }).close).toHaveBeenCalledOnce()
  })

  it('随主窗口打开时不自己关窗——关窗由调用方的一次性监听负责', () => {
    const win = fakeWindow()
    registerCookieAssistantIpc(win, {})
    for (const fn of state.listeners.get('cookie-saved') ?? []) fn()
    expect((win as unknown as { close: () => void }).close).not.toHaveBeenCalled()
  })
})

describe('browserAssistant 的 IPC 注册', () => {
  const HANDLE_CHANNELS = [
    'get-any-available-puppeteer-executable',
    'get-last-used-and-available-browser',
    'save-last-used-and-available-browser-info',
    'download-browser-with-downloader'
  ]

  it('注册**不抛**，四个 handler 与保存通道都在', () => {
    expect(() => registerBrowserAssistantIpc(fakeWindow())).not.toThrow()
    for (const ch of HANDLE_CHANNELS) {
      expect(state.handlers.has(ch), `${ch} 应已注册`).toBe(true)
    }
    expect(listenerCount('browser-config-saved')).toBe(1)
  })

  it('重复注册是幂等的', () => {
    registerBrowserAssistantIpc(fakeWindow())
    expect(() => registerBrowserAssistantIpc(fakeWindow())).not.toThrow()
    expect(listenerCount('browser-config-saved')).toBe(1)
  })

  it('**独立模式下保存后要关窗**', () => {
    const win = fakeWindow()
    registerBrowserAssistantIpc(win, { standalone: true })
    for (const fn of state.listeners.get('browser-config-saved') ?? []) fn()
    expect((win as unknown as { close: () => void }).close).toHaveBeenCalledOnce()
  })

  it('随主窗口打开时不自己关窗', () => {
    const win = fakeWindow()
    registerBrowserAssistantIpc(win)
    for (const fn of state.listeners.get('browser-config-saved') ?? []) fn()
    expect((win as unknown as { close: () => void }).close).not.toHaveBeenCalled()
  })

  it('unregister 之后 handler 与 listener 都摘干净', () => {
    const reg = registerBrowserAssistantIpc(fakeWindow())
    reg.unregister()
    for (const ch of HANDLE_CHANNELS) {
      expect(state.handlers.has(ch)).toBe(false)
    }
    expect(listenerCount('browser-config-saved')).toBe(0)
  })
})

/**
 * 登录浏览器子进程的生命周期 vs 助手窗口的生命周期。
 *
 * 子进程的 `exit` 与 `data` 回调里要往窗口的渲染层发消息，而它们的触发时刻不由窗口决定：
 * 用户保存或取消 → 窗口关闭 → `closed` 里 `killSubprocess()` → 子进程退出 → `exit` 回调触发，
 * 此时窗口**早已销毁**。对已销毁的 `win` 取 `webContents` 会抛
 * `TypeError: Object has been destroyed`，在主进程里就是一个未捕获异常。
 */
describe('cookieAssistant 登录子进程与窗口的生命周期', () => {
  const LAUNCH = 'launch-bosszhipin-login-page-with-preload-extension'

  /** 模拟 Electron：销毁后取 webContents 会抛，isDestroyed() 仍可安全调用 */
  function destroyableWindow() {
    let destroyed = false
    const send = vi.fn()
    const win = {
      close: vi.fn(),
      isDestroyed: () => destroyed,
      get webContents() {
        if (destroyed) throw new TypeError('Object has been destroyed')
        return { send }
      }
    }
    return {
      win: win as never,
      send,
      destroy: () => {
        destroyed = true
      }
    }
  }

  async function launch() {
    const handler = (state.listeners.get(LAUNCH) ?? [])[0] as (ev: unknown) => Promise<void>
    await handler({ sender: {} })
  }

  beforeEach(() => {
    childState.children.length = 0
    jsonStreamState.onData = null
  })

  it('窗口仍在时：子进程退出 → 通知渲染层「登录页已关闭」（对照组）', async () => {
    const { win, send } = destroyableWindow()
    registerCookieAssistantIpc(win, {})
    await launch()
    childState.children[0].emit('exit')
    expect(send).toHaveBeenCalledWith('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')
  })

  it('**窗口已销毁后子进程才退出：不抛，也不再发消息**', async () => {
    const { win, send, destroy } = destroyableWindow()
    registerCookieAssistantIpc(win, {})
    await launch()
    destroy()
    expect(() => childState.children[0].emit('exit')).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('**窗口已销毁后才收到采集到的 Cookie：不抛**', async () => {
    const { win, send, destroy } = destroyableWindow()
    registerCookieAssistantIpc(win, {})
    await launch()
    destroy()
    expect(() =>
      jsonStreamState.onData?.({ type: 'BOSS_ZHIPIN_COOKIE_COLLECTED', cookies: [] })
    ).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('窗口仍在时：采集到 Cookie → 转发给渲染层（对照组）', async () => {
    const { win, send } = destroyableWindow()
    registerCookieAssistantIpc(win, {})
    await launch()
    jsonStreamState.onData?.({ type: 'BOSS_ZHIPIN_COOKIE_COLLECTED', cookies: [1] })
    expect(send).toHaveBeenCalledWith('BOSS_ZHIPIN_COOKIE_COLLECTED', {
      type: 'BOSS_ZHIPIN_COOKIE_COLLECTED',
      cookies: [1]
    })
  })

  /**
   * 同一处回调还有第二个问题：重新点「启动浏览器」会先杀旧的、再起新的，
   * 而旧进程的 exit 事件是**异步**到达的。原实现无条件把「当前子进程」置空，
   * 于是新起的那个被它抹掉——之后再也没有人持有它的句柄，既关不掉、也杀不了。
   */
  it('**旧子进程的迟到退出不能抹掉新子进程**', async () => {
    const { win, send } = destroyableWindow()
    const reg = registerCookieAssistantIpc(win, {})
    await launch()
    await launch()
    const [first, second] = childState.children

    first.emit('exit') // 旧的才退出

    // 新的还开着：不该告诉渲染层「登录页已关闭」
    expect(send).not.toHaveBeenCalled()
    // 并且句柄还在：窗口关闭时能把它杀掉
    reg.killSubprocess()
    expect(second.kill).toHaveBeenCalled()
  })

  it('渲染层主动 kill 之后子进程退出，仍照常通知（保持原行为）', async () => {
    const { win, send } = destroyableWindow()
    registerCookieAssistantIpc(win, {})
    await launch()
    const kill = (state.listeners.get('kill-bosszhipin-login-page-with-preload-extension') ??
      [])[0] as () => Promise<void>
    await kill()
    childState.children[0].emit('exit')
    expect(send).toHaveBeenCalledWith('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')
  })
})
