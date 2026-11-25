import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyPlaywrightBrowsersPathEnv, playwrightBrowsersPath } from './playwright-path'

const originalBrowsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH

afterEach(() => {
  if (originalBrowsersPath === undefined) {
    delete process.env.PLAYWRIGHT_BROWSERS_PATH
  } else {
    process.env.PLAYWRIGHT_BROWSERS_PATH = originalBrowsersPath
  }
})

describe('playwrightBrowsersPath', () => {
  it('指向运行时目录下的 browser/playwright', () => {
    expect(playwrightBrowsersPath.endsWith(path.join('browser', 'playwright'))).toBe(true)
  })

  it('应用后写入 PLAYWRIGHT_BROWSERS_PATH', () => {
    applyPlaywrightBrowsersPathEnv()
    expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBe(playwrightBrowsersPath)
  })
})
