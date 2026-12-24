import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const electronMock = vi.hoisted(() => ({
  userDataPath: '',
  systemDark: false
}))

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => electronMock.userDataPath)
  },
  nativeTheme: {
    get shouldUseDarkColors() {
      return electronMock.systemDark
    }
  }
}))

import {
  getWindowBackgroundColor,
  normalizeAppearanceScheme,
  readAppearanceScheme,
  writeAppearanceScheme
} from './appearance-theme'

beforeEach(() => {
  electronMock.userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-appearance-theme-'))
  electronMock.systemDark = false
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
})
