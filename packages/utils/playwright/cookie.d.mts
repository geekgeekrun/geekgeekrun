import type { BrowserContext } from 'playwright'

/** Playwright `context.cookies()` 的单条输出。 */
export type PlaywrightCookie = Awaited<ReturnType<BrowserContext['cookies']>>[number]

/** `context.addCookies()` 的单条入参。 */
export type PlaywrightCookieParam = Parameters<BrowserContext['addCookies']>[0][number]

/** 应用落盘格式：在 Playwright cookie 基础上补 `session`（Playwright 用 expires === -1 表达）。 */
export type AppCookie = PlaywrightCookie & { session: boolean }

export function toAppCookie(cookie: PlaywrightCookie): AppCookie
export function toAppCookieList(cookies: unknown): AppCookie[]

export const DEFAULT_COOKIE_URL: string

export function toPlaywrightCookie(
  cookie: Record<string, unknown>,
  options?: { defaultUrl?: string }
): PlaywrightCookieParam | null

export function toPlaywrightCookieList(
  cookies: unknown,
  options?: { defaultUrl?: string }
): PlaywrightCookieParam[]
