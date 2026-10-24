export declare const BROWSER_INIT_TEST_FLAG: string
export declare const BROWSER_INIT_TEST_SELECTOR: string
export declare const BROWSER_INIT_TIMEOUT_MS: number
export declare const BROWSER_INIT_TEST_HTML: string

/** Puppeteer 与 Playwright 的 Page 都满足的最小接口 */
export interface BrowserInitTestPage {
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' }): Promise<unknown>
  $eval(selector: string, fn: (el: Element) => string | null): Promise<unknown>
  close(): Promise<unknown>
}

/** 每次启动写一份新的测试页到临时目录，返回可直接 file:// 打开的路径 */
export declare function writeBrowserInitTestPage(dir?: string): string
export declare function removeBrowserInitTestPage(pagePath: string): void

export declare function runBrowserInitTest(
  page: BrowserInitTestPage,
  pagePath: string
): Promise<boolean>

export declare class BrowserInitTimeoutError extends Error {
  readonly code: 'BROWSER_INIT_TIMEOUT'
  readonly timeoutMs: number
}

/** 启动 + 测试页校验的一步封装：写临时页、15s 总时限、读标记、关页面、删临时文件 */
export declare function launchBrowserWithInitTest<T>(params: {
  start: () => Promise<T>
  openPage: (handle: T) => Promise<BrowserInitTestPage>
  close: (handle: T) => Promise<void>
  timeoutMs?: number
  onVerified?: (handle: T) => void | Promise<void>
}): Promise<T>

export declare function runInitStageWithTimeout<T>(params: {
  start: () => Promise<T>
  verify: (handle: T) => Promise<boolean>
  close: (handle: T) => Promise<void>
  timeoutMs?: number
}): Promise<T>
