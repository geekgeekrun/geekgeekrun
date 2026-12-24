import { app, nativeTheme } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export type AppearanceScheme = 'light' | 'dark' | 'system'

const APPEARANCE_THEME_FILE = 'appearance-theme.json'
const DARK_WINDOW_BACKGROUND = '#141414'
const LIGHT_WINDOW_BACKGROUND = '#ffffff'

export function normalizeAppearanceScheme(value: unknown): AppearanceScheme {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system'
}

function getAppearanceThemeFilePath(): string | null {
  try {
    if (!app || typeof app.getPath !== 'function') return null
    return path.join(app.getPath('userData'), APPEARANCE_THEME_FILE)
  } catch {
    return null
  }
}

export function readAppearanceScheme(): AppearanceScheme {
  const filePath = getAppearanceThemeFilePath()
  if (!filePath) return 'system'
  try {
    const raw = fs.readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as { scheme?: unknown }
    return normalizeAppearanceScheme(parsed?.scheme)
  } catch {
    return 'system'
  }
}

export function writeAppearanceScheme(value: unknown): AppearanceScheme {
  const scheme = normalizeAppearanceScheme(value)
  const filePath = getAppearanceThemeFilePath()
  if (!filePath) return scheme
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify({ scheme }), 'utf-8')
  } catch {
    // 主题镜像写盘失败不影响当前渲染层主题
  }
  return scheme
}

export function getWindowBackgroundColor(): string {
  const scheme = readAppearanceScheme()
  let systemDark = false
  try {
    systemDark = nativeTheme?.shouldUseDarkColors === true
  } catch {
    systemDark = false
  }
  const dark = scheme === 'dark' || (scheme === 'system' && systemDark)
  return dark ? DARK_WINDOW_BACKGROUND : LIGHT_WINDOW_BACKGROUND
}

export interface AppearanceApplyResult {
  scheme: AppearanceScheme
  /** 应用 themeSource 后 Electron 实际解析出的深浅色结果 */
  isDark: boolean
}

/**
 * 把主题同步到 Electron nativeTheme（原生标题栏/菜单/系统配色）。
 * 返回应用后的解析结果：scheme=system 时即系统真实主题（themeSource 已切回 system）。
 */
export function applyNativeThemeScheme(value: unknown): AppearanceApplyResult {
  const scheme = normalizeAppearanceScheme(value)
  try {
    if (nativeTheme) nativeTheme.themeSource = scheme
  } catch {
    // 非 Electron 测试替身下忽略
  }
  let isDark = false
  try {
    isDark = nativeTheme?.shouldUseDarkColors === true
  } catch {
    isDark = scheme === 'dark'
  }
  return { scheme, isDark }
}

/** 进程启动（app ready 后）按已持久化镜像初始化 nativeTheme。 */
export function applyNativeThemeFromAppearance(): AppearanceScheme {
  const scheme = readAppearanceScheme()
  try {
    if (nativeTheme) nativeTheme.themeSource = scheme
  } catch {
    // 忽略
  }
  return scheme
}
