// 把 Playwright `context.cookies()` 的输出补齐为应用侧期望的 cookie 格式。
//
// 背景：应用的 checkCookieListFormat 要求每条 cookie 至少含
//   name / value / domain / path / secure / session / httpOnly。
// Playwright 提供 name/value/domain/path/expires/httpOnly/secure/sameSite——
// 缺少 `session` 字段（Playwright 用 expires === -1 表示会话 cookie）。
// 直接落盘/粘贴会被判「Cookie 格式无效 - 部分字段缺失」。此处补齐 session。
//
// 兼容性：puppeteer 的 page.setCookie（主流程回注）会忽略多余字段，故补 session 无副作用。

/** 单条：Playwright cookie → 应用 cookie（补 session，保留其余字段）。 */
export function toAppCookie(cookie) {
  const isSession =
    cookie.expires === -1 || cookie.expires === undefined || cookie.expires === null
  return { session: isSession, ...cookie }
}

/** 列表：批量转换；非数组入参返回空数组。 */
export function toAppCookieList(cookies) {
  return (Array.isArray(cookies) ? cookies : []).map(toAppCookie)
}
