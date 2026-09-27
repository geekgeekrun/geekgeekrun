import type { Page } from 'playwright'

/**
 * 拦截 `page` 上的请求：`predictor` 返回 true 的放行，false 的 abort。
 */
export function blockNavigation(
  page: Page,
  predictor?: (request: import('playwright').Request) => boolean
): Promise<void>
