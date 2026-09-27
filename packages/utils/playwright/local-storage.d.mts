import type { BrowserContext } from 'playwright'

/**
 * 在 `url` 所属域下写入一批 localStorage 键值。
 *
 * 入参是 **BrowserContext**（页面由它创建）。Puppeteer 版收的是 `browser`，
 * 两者不可互换——仓库里两版并存（`utils/puppeteer/local-storage.mjs` 供仍是
 * Puppeteer 的自动开聊主脚本使用）。
 */
export function setDomainLocalStorage(
  context: BrowserContext,
  url: string,
  kv: Record<string, string>
): Promise<void>
