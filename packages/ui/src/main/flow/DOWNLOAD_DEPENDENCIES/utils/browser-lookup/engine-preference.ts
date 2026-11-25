import * as path from 'node:path'
import * as fsPromise from 'node:fs/promises'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import type { BrowserEngine } from './types'

export const DEFAULT_PLAYWRIGHT_BROWSER_ENGINE: BrowserEngine = 'chromium'

const BROWSER_ENGINES: BrowserEngine[] = ['chromium', 'firefox', 'webkit']

export const playwrightBrowserEngineFilePath = path.join(
  getRuntimeFolderPath(),
  'storage',
  'playwright-browser-engine'
)

export const isBrowserEngine = (value: unknown): value is BrowserEngine =>
  typeof value === 'string' && BROWSER_ENGINES.includes(value as BrowserEngine)

export async function getPlaywrightBrowserEngine(): Promise<BrowserEngine> {
  try {
    const content = (await fsPromise.readFile(playwrightBrowserEngineFilePath)).toString().trim()
    return isBrowserEngine(content) ? content : DEFAULT_PLAYWRIGHT_BROWSER_ENGINE
  } catch {
    return DEFAULT_PLAYWRIGHT_BROWSER_ENGINE
  }
}

export async function savePlaywrightBrowserEngine(engine: BrowserEngine): Promise<void> {
  if (!isBrowserEngine(engine)) return
  await fsPromise.mkdir(path.dirname(playwrightBrowserEngineFilePath), { recursive: true })
  await fsPromise.writeFile(playwrightBrowserEngineFilePath, engine)
}
