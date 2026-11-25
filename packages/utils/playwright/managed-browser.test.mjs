import { afterEach, describe, expect, it, vi } from 'vitest'
import { getManagedBrowserExecutablePath } from './managed-browser.mjs'

const state = vi.hoisted(() => ({
  firefoxPath: process.execPath,
  webkitPath: '/definitely-missing/webkit',
  throwFirefox: false
}))

vi.mock('playwright', () => ({
  firefox: {
    executablePath: () => {
      if (state.throwFirefox) throw new Error('firefox not installed')
      return state.firefoxPath
    }
  },
  webkit: {
    executablePath: () => state.webkitPath
  }
}))

afterEach(() => {
  state.firefoxPath = process.execPath
  state.webkitPath = '/definitely-missing/webkit'
  state.throwFirefox = false
})

describe('getManagedBrowserExecutablePath', () => {
  it('firefox 构建存在时返回路径', () => {
    expect(getManagedBrowserExecutablePath('firefox')).toBe(process.execPath)
  })

  it('webkit 构建不存在时返回 null', () => {
    expect(getManagedBrowserExecutablePath('webkit')).toBeNull()
  })

  it('executablePath 抛错时返回 null', () => {
    state.throwFirefox = true
    expect(getManagedBrowserExecutablePath('firefox')).toBeNull()
  })

  it('非托管引擎返回 null', () => {
    expect(getManagedBrowserExecutablePath('chromium')).toBeNull()
  })
})
