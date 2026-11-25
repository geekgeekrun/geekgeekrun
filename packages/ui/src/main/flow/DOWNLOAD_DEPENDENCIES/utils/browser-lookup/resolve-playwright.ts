import type { BrowserInfo } from '../browser-history'
import type { BrowserEngine } from './types'

export interface PlaywrightBrowserResolution {
  engine: BrowserEngine
  needsDownload: boolean
  browser: BrowserInfo | null
}

export interface PlaywrightResolverDeps {
  getEngine: () => Promise<BrowserEngine>
  resolveChromium: () => Promise<BrowserInfo | null>
  getManagedExecutablePath: (engine: 'firefox' | 'webkit') => Promise<string | null>
}

export async function resolvePlaywrightBrowserWithDeps(
  deps: PlaywrightResolverDeps
): Promise<PlaywrightBrowserResolution> {
  const engine = await deps.getEngine().catch(() => 'chromium' as BrowserEngine)

  if (engine === 'chromium') {
    const browser = await deps.resolveChromium().catch(() => null)
    return { engine, needsDownload: false, browser }
  }

  const executablePath = await deps.getManagedExecutablePath(engine).catch(() => null)
  if (!executablePath) {
    return { engine, needsDownload: true, browser: null }
  }

  return {
    engine,
    needsDownload: false,
    browser: {
      browser: engine === 'firefox' ? 'Playwright Firefox' : 'Playwright WebKit',
      executablePath,
      engine,
      compatibility: 'managed'
    }
  }
}
