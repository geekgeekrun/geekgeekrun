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
