import type { BrowserInfo } from '../browser-history'
import type { UsableBrowser } from './types'

export interface ChromiumResolverDeps {
  getRecord: () => Promise<BrowserInfo | null>
  getCached: () => Promise<BrowserInfo | null>
  getVerified: () => Promise<UsableBrowser[]>
  getChromeBin: () => Promise<BrowserInfo | null>
  getDegraded: () => Promise<UsableBrowser[]>
  saveRecord: (browser: BrowserInfo) => Promise<void>
  removeRecord: () => Promise<void>
}

export interface ResolveChromiumOptions {
  ignoreCached?: boolean
  noSave?: boolean
}

const toBrowserInfo = (browser: UsableBrowser): BrowserInfo => ({
  browser: `${browser.candidate.displayName} ${browser.version}`,
  executablePath: browser.executablePath,
  engine: 'chromium',
  compatibility: browser.candidate.tier
})

export async function resolveChromiumBrowserWithDeps(
  options: ResolveChromiumOptions,
  deps: ChromiumResolverDeps
): Promise<BrowserInfo | null> {
  if (!options.ignoreCached) {
    const record = await deps.getRecord().catch(() => null)
    if (record && (!record.engine || record.engine === 'chromium')) {
      return record
    }
  }

  const cached = await deps.getCached().catch(() => null)
  if (cached) {
    if (!options.noSave) await deps.saveRecord(cached).catch(() => undefined)
    return cached
  }

  const verified = await deps.getVerified().catch(() => [])
  if (verified.length > 0) {
    const browser = toBrowserInfo(verified[0])
    if (!options.noSave) await deps.saveRecord(browser).catch(() => undefined)
    return browser
  }

  const chromeBin = await deps.getChromeBin().catch(() => null)
  if (chromeBin) {
    if (!options.noSave) await deps.saveRecord(chromeBin).catch(() => undefined)
    return chromeBin
  }

  const degraded = await deps.getDegraded().catch(() => [])
  if (degraded.length > 0) {
    const browser = toBrowserInfo(degraded[0])
    if (!options.noSave) await deps.saveRecord(browser).catch(() => undefined)
    return browser
  }

  await deps.removeRecord().catch(() => undefined)
  return null
}
