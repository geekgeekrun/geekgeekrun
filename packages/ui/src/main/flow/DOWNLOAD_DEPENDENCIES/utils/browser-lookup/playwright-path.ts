import * as path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

export const playwrightBrowsersPath = path.join(getRuntimeFolderPath(), 'browser', 'playwright')

export const applyPlaywrightBrowsersPathEnv = (): void => {
  process.env.PLAYWRIGHT_BROWSERS_PATH = playwrightBrowsersPath
}
