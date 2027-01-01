import { computed, ref } from 'vue'

export type ColorScheme = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'geekgeekrun-color-scheme'
const APPEARANCE_THEME_CHANNEL = 'appearance-theme:set'
const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
const scheme = ref<ColorScheme>('system')
const systemDark = ref(mediaQuery.matches)
let initialized = false

interface AppearanceThemeApplyResult {
  scheme?: string
  isDark?: boolean
}

/**
 * 把主题镜像给主进程，同时让主进程更新 nativeTheme（原生标题栏/菜单）与窗口背景色。
 * 主进程返回应用后的实际深浅色结果，供「跟随系统」切回时拿到真实系统主题。
 * 单元测试/非 Electron 环境下 window.electron 不存在，跳过即可。
 */
async function syncSchemeToMain(value: ColorScheme): Promise<AppearanceThemeApplyResult | null> {
  try {
    const ipcRenderer = window.electron?.ipcRenderer
    if (!ipcRenderer) return null
    if (typeof ipcRenderer.invoke === 'function') {
      return ((await ipcRenderer.invoke(APPEARANCE_THEME_CHANNEL, value)) ??
        null) as AppearanceThemeApplyResult | null
    }
    if (typeof ipcRenderer.send === 'function') {
      ipcRenderer.send(APPEARANCE_THEME_CHANNEL, value)
    }
  } catch {
    // 主进程不可用时不影响渲染层主题
  }
  return null
}

function getStoredScheme(): ColorScheme | null {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : null
}

function resolveDark(value: ColorScheme) {
  return value === 'dark' || (value === 'system' && systemDark.value)
}

function applyScheme() {
  const root = document.documentElement
  root.classList.toggle('dark', resolveDark(scheme.value))
  root.style.colorScheme = resolveDark(scheme.value) ? 'dark' : 'light'
}

export function initColorScheme() {
  if (initialized) return
  initialized = true
  scheme.value = getStoredScheme() ?? 'system'
  applyScheme()
  void syncSchemeToMain(scheme.value)
  mediaQuery.addEventListener('change', (event) => {
    systemDark.value = event.matches
    if (scheme.value === 'system') {
      applyScheme()
    }
  })
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    scheme.value =
      event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : 'system'
    applyScheme()
  })
}

export function useColorScheme() {
  initColorScheme()

  const isDark = computed(() => resolveDark(scheme.value))

  async function setScheme(value: ColorScheme) {
    scheme.value = value
    localStorage.setItem(STORAGE_KEY, value)
    if (value !== 'system') {
      applyScheme()
    }
    const result = await syncSchemeToMain(value)
    if (value === 'system' && result && typeof result.isDark === 'boolean') {
      systemDark.value = result.isDark
    }
    applyScheme()
  }

  return { scheme, isDark, setScheme }
}
