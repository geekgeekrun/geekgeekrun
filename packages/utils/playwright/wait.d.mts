import type { BrowserContext, Page } from 'playwright'

/**
 * 等到 `context` 里出现一个满足 `predicate` 的页面；超时则 reject。
 *
 * 第一个入参是 **BrowserContext**，不是 Browser —— Playwright 的页面隶属 context，
 * `Browser` 上既没有 `pages()` 也没有 `'page'` 事件。类型声明存在的意义就是把这个
 * 区别变成编译期错误：此前调用方误传 `page.browser()`，运行时才在
 * `context.pages()` 处抛 TypeError，且被浮空的轮询吞掉，只表现为超时。
 */
export function waitForPage(
  context: BrowserContext,
  predicate: (page: Page) => boolean | Promise<boolean>,
  options?: { polling?: number; timeout?: number }
): Promise<Page>
