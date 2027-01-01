import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const STORAGE_KEY = 'geekgeekrun-color-scheme'
const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

type MediaChangeListener = (event: MediaQueryListEvent) => void
type StorageListener = (event: StorageEvent) => void

function createMediaQueryList(initialMatches: boolean) {
  let matches = initialMatches
  const listeners = new Set<MediaChangeListener>()
  const addEventListener = vi.fn((type: string, listener: MediaChangeListener) => {
    if (type === 'change') listeners.add(listener)
  })
  const list = {
    get matches() {
      return matches
    },
    media: DARK_MEDIA_QUERY,
    onchange: null,
    addEventListener,
    removeEventListener: vi.fn((type: string, listener: MediaChangeListener) => {
      if (type === 'change') listeners.delete(listener)
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn()
  } as unknown as MediaQueryList

  return {
    list,
    addEventListener,
    emit(nextMatches: boolean) {
      matches = nextMatches
      const event = { matches: nextMatches, media: DARK_MEDIA_QUERY } as MediaQueryListEvent
      for (const listener of [...listeners]) {
        listener(event)
      }
    }
  }
}

async function loadModule(options: { stored?: string; systemDark?: boolean } = {}) {
  const media = createMediaQueryList(options.systemDark ?? false)
  vi.spyOn(window, 'matchMedia').mockReturnValue(media.list)

  const storageListeners: StorageListener[] = []
  const originalAddEventListener = window.addEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation(((
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    eventListenerOptions?: boolean | AddEventListenerOptions
  ) => {
    if (type === 'storage') {
      if (listener) storageListeners.push(listener as unknown as StorageListener)
      return
    }
    return originalAddEventListener(type, listener, eventListenerOptions)
  }) as typeof window.addEventListener)

  if (options.stored !== undefined) {
    localStorage.setItem(STORAGE_KEY, options.stored)
  }

  vi.resetModules()
  const mod = await import('./useColorScheme')

  return {
    mod,
    media,
    storageListeners,
    emitStorage(newValue: string | null, key: string | null = STORAGE_KEY) {
      for (const listener of [...storageListeners]) {
        listener({ key, newValue } as StorageEvent)
      }
    }
  }
}

function rootIsDark() {
  return document.documentElement.classList.contains('dark')
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('class')
  document.documentElement.removeAttribute('style')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
  localStorage.clear()
  document.documentElement.removeAttribute('class')
  document.documentElement.removeAttribute('style')
})

describe('useColorScheme', () => {
  it('没有存储值时默认跟随系统，并按系统主题应用', async () => {
    const { mod } = await loadModule({ systemDark: true })
    const { scheme, isDark } = mod.useColorScheme()

    expect(scheme.value).toBe('system')
    expect(isDark.value).toBe(true)
    expect(rootIsDark()).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('系统为浅色时默认解析为明亮模式', async () => {
    const { mod } = await loadModule({ systemDark: false })
    const { scheme, isDark } = mod.useColorScheme()

    expect(scheme.value).toBe('system')
    expect(isDark.value).toBe(false)
    expect(rootIsDark()).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('存储值非法时回退为跟随系统', async () => {
    const { mod } = await loadModule({ stored: 'sepia', systemDark: true })
    const { scheme } = mod.useColorScheme()

    expect(scheme.value).toBe('system')
    expect(rootIsDark()).toBe(true)
  })

  it('读取已持久化的手动选择，即使与系统主题相反', async () => {
    const { mod } = await loadModule({ stored: 'dark', systemDark: false })
    const { scheme, isDark } = mod.useColorScheme()

    expect(scheme.value).toBe('dark')
    expect(isDark.value).toBe(true)
    expect(rootIsDark()).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('setScheme 立即应用主题并写入 localStorage', async () => {
    const { mod } = await loadModule({ systemDark: false })
    const { scheme, isDark, setScheme } = mod.useColorScheme()

    setScheme('dark')
    expect(scheme.value).toBe('dark')
    expect(isDark.value).toBe(true)
    expect(rootIsDark()).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark')

    setScheme('light')
    expect(scheme.value).toBe('light')
    expect(isDark.value).toBe(false)
    expect(rootIsDark()).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light')
  })

  it('跟随系统模式下响应系统主题变化', async () => {
    const { mod, media } = await loadModule({ systemDark: false })
    const { isDark } = mod.useColorScheme()

    media.emit(true)
    expect(isDark.value).toBe(true)
    expect(rootIsDark()).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')

    media.emit(false)
    expect(isDark.value).toBe(false)
    expect(rootIsDark()).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('手动模式下系统主题变化不改变界面，但后续切回跟随系统会使用最新系统值', async () => {
    const { mod, media } = await loadModule({ stored: 'light', systemDark: false })
    const { isDark, setScheme } = mod.useColorScheme()

    media.emit(true)
    expect(isDark.value).toBe(false)
    expect(rootIsDark()).toBe(false)

    await setScheme('system')
    expect(isDark.value).toBe(true)
    expect(rootIsDark()).toBe(true)
  })

  it('收到同 key 的 storage 事件时同步其他窗口的选择', async () => {
    const { mod, emitStorage } = await loadModule({ stored: 'light', systemDark: false })
    const { scheme, isDark } = mod.useColorScheme()

    emitStorage('dark')
    expect(scheme.value).toBe('dark')
    expect(isDark.value).toBe(true)
    expect(rootIsDark()).toBe(true)

    emitStorage('light')
    expect(scheme.value).toBe('light')
    expect(isDark.value).toBe(false)
    expect(rootIsDark()).toBe(false)
  })

  it('storage 事件为非本 key 时忽略；newValue 为空或非法时回退为跟随系统', async () => {
    const { mod, emitStorage } = await loadModule({ stored: 'dark', systemDark: false })
    const { scheme } = mod.useColorScheme()

    emitStorage('light', 'other-key')
    expect(scheme.value).toBe('dark')

    emitStorage('system')
    expect(scheme.value).toBe('system')

    emitStorage(null)
    expect(scheme.value).toBe('system')

    emitStorage('not-a-scheme')
    expect(scheme.value).toBe('system')
  })

  it('initColorScheme 幂等，重复调用不会重复注册监听', async () => {
    const { mod, media, storageListeners } = await loadModule({ systemDark: false })
    mod.initColorScheme()
    mod.initColorScheme()

    expect(media.addEventListener).toHaveBeenCalledTimes(1)
    expect(storageListeners).toHaveLength(1)
  })

  it('初始化与切换主题时把当前模式同步给主进程（用于窗口背景色与 nativeTheme）', async () => {
    const invoke = vi.fn(async (_channel: string, scheme: string) => ({
      scheme,
      isDark: scheme === 'dark'
    }))
    vi.stubGlobal('electron', { ipcRenderer: { invoke } })
    const { mod } = await loadModule({ stored: 'light', systemDark: false })
    const { setScheme } = mod.useColorScheme()
    await Promise.resolve()
    expect(invoke).toHaveBeenCalledWith('appearance-theme:set', 'light')

    await setScheme('dark')
    expect(invoke).toHaveBeenLastCalledWith('appearance-theme:set', 'dark')
  })

  it('切回跟随系统时采用主进程返回的真实系统主题', async () => {
    const invoke = vi.fn(async () => ({ scheme: 'system', isDark: false }))
    vi.stubGlobal('electron', { ipcRenderer: { invoke } })
    const { mod } = await loadModule({ stored: 'dark', systemDark: true })
    const { setScheme, isDark } = mod.useColorScheme()

    await setScheme('system')
    expect(isDark.value).toBe(false)
    expect(rootIsDark()).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })
})
