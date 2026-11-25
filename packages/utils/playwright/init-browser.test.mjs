import { describe, expect, it } from 'vitest'
import { initBrowser } from './init-browser.mjs'

describe('initBrowser', () => {
  it('未知引擎抛错，不静默回退到 Chromium', async () => {
    await expect(initBrowser({ browserType: 'safari' })).rejects.toThrow(/unsupported browserType/)
  })
})
