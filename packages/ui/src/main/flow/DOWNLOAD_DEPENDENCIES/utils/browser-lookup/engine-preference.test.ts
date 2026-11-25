import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BrowserEngine } from './types'
import {
  DEFAULT_PLAYWRIGHT_BROWSER_ENGINE,
  getPlaywrightBrowserEngine,
  playwrightBrowserEngineFilePath,
  savePlaywrightBrowserEngine
} from './engine-preference'

beforeEach(() => {
  fs.rmSync(playwrightBrowserEngineFilePath, { force: true })
})

afterEach(() => {
  fs.rmSync(playwrightBrowserEngineFilePath, { force: true })
})

describe('playwright-browser-engine', () => {
  it('缺少文件时默认 chromium', async () => {
    await expect(getPlaywrightBrowserEngine()).resolves.toBe(DEFAULT_PLAYWRIGHT_BROWSER_ENGINE)
  })

  it('保存后可读回', async () => {
    await savePlaywrightBrowserEngine('firefox')

    expect(fs.readFileSync(playwrightBrowserEngineFilePath, 'utf-8')).toBe('firefox')
    await expect(getPlaywrightBrowserEngine()).resolves.toBe('firefox')
  })

  it('非法内容回落 chromium', async () => {
    fs.mkdirSync(path.dirname(playwrightBrowserEngineFilePath), { recursive: true })
    fs.writeFileSync(playwrightBrowserEngineFilePath, 'safari')

    await expect(getPlaywrightBrowserEngine()).resolves.toBe(DEFAULT_PLAYWRIGHT_BROWSER_ENGINE)
  })

  it('非法写入被忽略', async () => {
    await savePlaywrightBrowserEngine('safari' as BrowserEngine)

    expect(fs.existsSync(playwrightBrowserEngineFilePath)).toBe(false)
  })
})
