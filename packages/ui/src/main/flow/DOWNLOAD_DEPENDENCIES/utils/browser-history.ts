import * as path from 'path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import * as fs from 'fs'
import * as fsPromise from 'fs/promises'
import type { BrowserCompatibility, BrowserEngine } from './browser-lookup/types'

export interface BrowserInfo {
  browser: string
  executablePath: string
  engine?: BrowserEngine
  compatibility?: BrowserCompatibility
}

const CONFIG_VERSION = 3

const BROWSER_ENGINES: BrowserEngine[] = ['chromium', 'firefox', 'webkit']
const BROWSER_COMPATIBILITIES: BrowserCompatibility[] = [
  'verified',
  'degraded',
  'managed',
  'user-specified'
]

const isBrowserEngine = (value: string | undefined): value is BrowserEngine =>
  Boolean(value && BROWSER_ENGINES.includes(value as BrowserEngine))

const isBrowserCompatibility = (value: string | undefined): value is BrowserCompatibility =>
  Boolean(value && BROWSER_COMPATIBILITIES.includes(value as BrowserCompatibility))

const runtimeFolderPath = getRuntimeFolderPath()
export const lastUsedBrowserRecordFilePath = path.join(
  runtimeFolderPath,
  'storage',
  'last-used-browser-record'
)
/**
 * check if last used browser is still available.
 *
 * look if last used one is exist, maybe it's downloaded by puppeteer
 * immediately return its path
 * else remove its history
 * @returns
 */
export const getLastUsedAndAvailableBrowser = async (): Promise<BrowserInfo | null> => {
  if (!fs.existsSync(lastUsedBrowserRecordFilePath)) {
    return null
  }
  try {
    const fileContent = (await fsPromise.readFile(lastUsedBrowserRecordFilePath)).toString()
    const [executablePath, browser, configVersion, engine, compatibility] = fileContent
      .split('\n')
      .map((it) => it.trim())
    if (
      !executablePath ||
      !fs.existsSync(executablePath) ||
      !Number(configVersion) ||
      Number(configVersion) < CONFIG_VERSION ||
      !isBrowserEngine(engine)
    ) {
      await removeLastUsedAndAvailableBrowserPath()
      return null
    }
    return {
      executablePath,
      browser,
      engine,
      compatibility: isBrowserCompatibility(compatibility) ? compatibility : 'user-specified'
    }
  } catch {
    await removeLastUsedAndAvailableBrowserPath()
    return null
  }
}

export const saveLastUsedAndAvailableBrowserInfo = async (browserInfo: BrowserInfo) => {
  try {
    const engine = browserInfo.engine ?? 'chromium'
    const compatibility = browserInfo.compatibility ?? 'user-specified'
    await fsPromise.mkdir(path.dirname(lastUsedBrowserRecordFilePath), { recursive: true })
    await fsPromise.writeFile(
      lastUsedBrowserRecordFilePath,
      [browserInfo.executablePath, browserInfo.browser, CONFIG_VERSION, engine, compatibility].join(
        '\n'
      )
    )
  } catch {
    console.warn('lastUsedBrowserRecordFile write error')
  }
}

export const removeLastUsedAndAvailableBrowserPath = async () => {
  if (!fs.existsSync(lastUsedBrowserRecordFilePath)) {
    return
  }
  await fsPromise.unlink(lastUsedBrowserRecordFilePath)
}
