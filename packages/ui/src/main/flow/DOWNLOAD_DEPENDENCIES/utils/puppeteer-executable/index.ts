import * as fs from 'node:fs'
import type { InstalledBrowser } from '@puppeteer/browsers'
import {
  saveLastUsedAndAvailableBrowserInfo,
  BrowserInfo,
  getLastUsedAndAvailableBrowser,
  removeLastUsedAndAvailableBrowserPath
} from '../browser-history'
import gtag from '../../../../utils/gtag'
import { EXPECT_CHROMIUM_BUILD_ID } from '../../../../../common/constant'
import { cacheDir } from '../../../../constant'
import { BROWSER_CANDIDATES } from '../browser-lookup/registry'
import { findUsableWindowsBrowsers } from '../browser-lookup/paths'
import type { ChromiumResolverDeps } from '../browser-lookup/resolve-chromium'
import { resolveChromiumBrowserWithDeps } from '../browser-lookup/resolve-chromium'
import { getPlaywrightBrowserEngine } from '../browser-lookup/engine-preference'
import { applyPlaywrightBrowsersPathEnv } from '../browser-lookup/playwright-path'
import type { PlaywrightBrowserResolution } from '../browser-lookup/resolve-playwright'
import { resolvePlaywrightBrowserWithDeps } from '../browser-lookup/resolve-playwright'
import { getManagedBrowserExecutablePath } from '@geekgeekrun/utils/playwright/managed-browser.mjs'

const getPuppeteerManagerModule = async () => {
  const puppeteerManager = await import('@puppeteer/browsers')

  return puppeteerManager
}

const getExpectCachedPuppeteerExecutable = async (): Promise<BrowserInfo> => {
  const puppeteerManager = await getPuppeteerManagerModule()

  const executablePath = puppeteerManager.computeExecutablePath({
    browser: puppeteerManager.Browser.CHROME,
    cacheDir,
    buildId: EXPECT_CHROMIUM_BUILD_ID
  })

  const browser =
    puppeteerManager.Browser.CHROME[0].toUpperCase() +
    puppeteerManager.Browser.CHROME.slice(1) +
    ' ' +
    EXPECT_CHROMIUM_BUILD_ID
  return {
    executablePath,
    browser,
    engine: 'chromium',
    compatibility: 'managed'
  }
}

const checkCachedPuppeteerExecutable = async () => {
  try {
    const executablePath = (await getExpectCachedPuppeteerExecutable()).executablePath
    return fs.existsSync(executablePath)
  } catch {
    // should limit [ERR_MODULE_NOT_FOUND]
    return false
  }
}

export const checkAndDownloadPuppeteerExecutable = async (
  options: {
    downloadProgressCallback?: (downloadedBytes: number, totalBytes: number) => void
    confirmContinuePromise?: Promise<void>
  } = {}
) => {
  const puppeteerManager = await getPuppeteerManagerModule()
  let installedBrowser: InstalledBrowser
  if (!(await checkCachedPuppeteerExecutable())) {
    gtag('need_download_browser')
    try {
      await options.confirmContinuePromise
    } catch {
      throw new Error('USER_CANCEL_DOWNLOAD_PUPPETEER')
    }
    // maybe the exist installation is broken.
    await puppeteerManager.uninstall({
      cacheDir,
      buildId: EXPECT_CHROMIUM_BUILD_ID,
      browser: puppeteerManager.Browser.CHROME
    })
    installedBrowser = await puppeteerManager.install({
      browser: puppeteerManager.Browser.CHROME,
      cacheDir,
      buildId: EXPECT_CHROMIUM_BUILD_ID,
      downloadProgressCallback: options.downloadProgressCallback,
      baseUrl: `https://registry.npmmirror.com/-/binary/chrome-for-testing`
    })
  } else {
    gtag('use_installed_browser')
    installedBrowser = (
      await puppeteerManager.getInstalledBrowsers({
        cacheDir
      })
    ).find((it) => it.buildId === EXPECT_CHROMIUM_BUILD_ID)!
  }

  return installedBrowser
}

export async function findAndLocateUserInstalledChromiumExecutableSync(): Promise<BrowserInfo> {
  const exceptChromiumMainVersion = Number(EXPECT_CHROMIUM_BUILD_ID.split('.')[0])
  const findChrome: typeof import('find-chrome-bin').findChrome = (await import('find-chrome-bin'))
    .findChrome
  const targetBrowser = await findChrome({
    min: exceptChromiumMainVersion + 1
  })
  if (!targetBrowser?.executablePath) {
    throw new Error('NO_EXPECT_CHROMIUM_FOUND')
  }
  return {
    executablePath: targetBrowser.executablePath,
    browser: targetBrowser.browser,
    engine: 'chromium',
    compatibility: 'verified'
  }
}

const verifiedCandidates = BROWSER_CANDIDATES.filter((candidate) => candidate.tier === 'verified')
const degradedCandidates = BROWSER_CANDIDATES.filter((candidate) => candidate.tier === 'degraded')

const chromiumResolverDeps: ChromiumResolverDeps = {
  getRecord: getLastUsedAndAvailableBrowser,
  getCached: async () => {
    if (!(await checkCachedPuppeteerExecutable())) return null
    return await getExpectCachedPuppeteerExecutable()
  },
  getVerified: async () => findUsableWindowsBrowsers({ candidates: verifiedCandidates }),
  getChromeBin: async () => {
    try {
      return await findAndLocateUserInstalledChromiumExecutableSync()
    } catch {
      return null
    }
  },
  getDegraded: async () => findUsableWindowsBrowsers({ candidates: degradedCandidates }),
  saveRecord: saveLastUsedAndAvailableBrowserInfo,
  removeRecord: removeLastUsedAndAvailableBrowserPath
}

export async function resolveChromiumBrowser(
  options: { ignoreCached?: boolean; noSave?: boolean } = {}
): Promise<BrowserInfo | null> {
  return resolveChromiumBrowserWithDeps(options, chromiumResolverDeps)
}

export async function resolvePlaywrightBrowser(): Promise<PlaywrightBrowserResolution> {
  applyPlaywrightBrowsersPathEnv()
  return resolvePlaywrightBrowserWithDeps({
    getEngine: getPlaywrightBrowserEngine,
    resolveChromium: () => resolveChromiumBrowser(),
    getManagedExecutablePath: async (engine) => getManagedBrowserExecutablePath(engine)
  })
}

export const getAnyAvailablePuppeteerExecutable = async (
  options: { ignoreCached?: boolean; noSave?: boolean } = {}
): Promise<BrowserInfo | null> => resolveChromiumBrowser(options)
