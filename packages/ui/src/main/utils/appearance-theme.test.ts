import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const electronMock = vi.hoisted(() => ({
  userDataPath: '',
  systemDark: false,
  themeSource: 'system' as 'system' | 'light' | 'dark'
}))

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => electronMock.userDataPath)
  },
  nativeTheme: {
    get themeSource() {
      return electronMock.themeSource
    },
    set themeSource(value: 'system' | 'light' | 'dark') {
      electronMock.themeSource = value
    },
    get shouldUseDarkColors() {
      return (
        electronMock.themeSource === 'dark' ||
        (electronMock.themeSource === 'system' && electronMock.systemDark)
      )
    }
  }
}))

import {
  applyNativeThemeFromAppearance,
  applyNativeThemeScheme,
  getWindowBackgroundColor,
  normalizeAppearanceScheme,
  readAppearanceScheme,
  writeAppearanceScheme
} from './appearance-theme'

beforeEach(() => {
  electronMock.userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-appearance-theme-'))
  electronMock.systemDark = false
  electronMock.themeSource = 'system'
})

afterEach(() => {
  fs.rmSync(electronMock.userDataPath, { recursive: true, force: true })
})

describe('appearance-theme', () => {
  it('规范化主题值，非法值回退 system', () => {
    expect(normalizeAppearanceScheme('light')).toBe('light')
    expect(normalizeAppearanceScheme('dark')).toBe('dark')
    expect(normalizeAppearanceScheme('system')).toBe('system')
    expect(normalizeAppearanceScheme('sepia')).toBe('system')
    expect(normalizeAppearanceScheme(null)).toBe('system')
  })

  it('没有镜像文件时默认跟随系统', () => {
    expect(readAppearanceScheme()).toBe('system')
  })

  it('写入后可读回，并忽略非法值', () => {
    writeAppearanceScheme('dark')
    expect(readAppearanceScheme()).toBe('dark')
    writeAppearanceScheme('bad')
    expect(readAppearanceScheme()).toBe('system')
  })

  it('按主题与系统状态返回窗口背景色', () => {
    expect(getWindowBackgroundColor()).toBe('#ffffff')

    electronMock.systemDark = true
    expect(getWindowBackgroundColor()).toBe('#141414')

    electronMock.systemDark = false
    writeAppearanceScheme('dark')
    expect(getWindowBackgroundColor()).toBe('#141414')

    electronMock.systemDark = true
    writeAppearanceScheme('light')
    expect(getWindowBackgroundColor()).toBe('#ffffff')
  })

  it('applyNativeThemeScheme 同步 nativeTheme.themeSource 并返回解析后的深浅色', () => {
    electronMock.systemDark = false
    expect(applyNativeThemeScheme('dark')).toEqual({ scheme: 'dark', isDark: true })
    expect(electronMock.themeSource).toBe('dark')

    expect(applyNativeThemeScheme('light')).toEqual({ scheme: 'light', isDark: false })
    expect(electronMock.themeSource).toBe('light')

    // 跟随系统：themeSource 切回 system，返回真实系统主题
    electronMock.systemDark = true
    expect(applyNativeThemeScheme('system')).toEqual({ scheme: 'system', isDark: true })
    expect(electronMock.themeSource).toBe('system')
  })

  it('applyNativeThemeFromAppearance 启动时按镜像恢复 nativeTheme', () => {
    writeAppearanceScheme('dark')
    expect(applyNativeThemeFromAppearance()).toBe('dark')
    expect(electronMock.themeSource).toBe('dark')

    writeAppearanceScheme('system')
    electronMock.systemDark = true
    expect(applyNativeThemeFromAppearance()).toBe('system')
    expect(electronMock.themeSource).toBe('system')
  })
})
