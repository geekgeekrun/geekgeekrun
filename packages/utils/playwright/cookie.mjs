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

// —— 反向：应用落盘 cookie → Playwright `context.addCookies()` 入参 ——
//
// 与上面互为反向。必要性在于 `addCookies` 的校验比 puppeteer 的 `page.setCookie` 严得多，
// 且**一条不合法就整批抛错**（不像 puppeteer 逐条注入、坏的那条自己失败）：
//   - `sameSite` 只接受 `'Strict' | 'Lax' | 'None'`。落盘里实际出现过 `'unspecified'`
//     （旧注入逻辑写的）与 EditThisCookie 导出的小写 `'lax'`/`'no_restriction'`，全是非法值。
//   - `url` 或 `domain`+`path` 二者必给其一。
//   - 只认 name/value/url/domain/path/expires/httpOnly/secure/sameSite；落盘里还带着
//     `session`/`priority`/`size`/`sourceScheme`（EditThisCookie/CDP 时代的字段），需剔除。
//   - `SameSite=None` 必须同时 `secure`，否则浏览器侧丢弃该 cookie。

/** `context.addCookies()` 认识的字段白名单之外的一律剔除。 */
const PLAYWRIGHT_COOKIE_FIELDS = [
  'name',
  'value',
  'domain',
  'path',
  'expires',
  'httpOnly',
  'secure',
  'sameSite'
]

/** 缺 domain/path 时用于兜底的 url（Playwright 会据此推导 domain/path）。 */
export const DEFAULT_COOKIE_URL = 'https://www.zhipin.com/'

/** 各来源的 sameSite 写法 → Playwright 枚举；无法映射返回 null（表示应剥离该字段）。 */
function normalizeSameSite(sameSite) {
  switch (String(sameSite ?? '').toLowerCase()) {
    case 'strict':
      return 'Strict'
    case 'lax':
      return 'Lax'
    case 'none':
    case 'no_restriction': // EditThisCookie 导出用法
      return 'None'
    default:
      // 'unspecified'（旧注入逻辑写入）、空值、未知写法：剥离，交由浏览器默认策略
      return null
  }
}

/**
 * 单条：应用 cookie → Playwright cookie。缺少 `name` 的返回 `null`（由列表层丢弃）。
 * @param {object} cookie
 * @param {{defaultUrl?: string}} [options]
 */
export function toPlaywrightCookie(cookie, { defaultUrl = DEFAULT_COOKIE_URL } = {}) {
  if (!cookie || typeof cookie.name !== 'string' || !cookie.name) {
    return null
  }
  const result = {}
  for (const field of PLAYWRIGHT_COOKIE_FIELDS) {
    if (cookie[field] !== undefined) {
      result[field] = cookie[field]
    }
  }
  result.value = String(cookie.value ?? '')

  // 会话 cookie：session 标记为真、或 expires 为 -1/空 → 不传 expires
  const isSession =
    cookie.session === true ||
    cookie.expires === -1 ||
    cookie.expires === undefined ||
    cookie.expires === null ||
    !Number.isFinite(Number(cookie.expires))
  if (isSession) {
    delete result.expires
  } else {
    result.expires = Number(cookie.expires)
  }

  // domain+path 不全时改用 url 兜底（二者必给其一）
  if (!result.domain || !result.path) {
    delete result.domain
    delete result.path
    result.url = defaultUrl
  }

  const sameSite = normalizeSameSite(cookie.sameSite)
  if (sameSite === null) {
    delete result.sameSite
  } else if (sameSite === 'None' && result.secure !== true) {
    // SameSite=None 未同时 secure 会被浏览器丢弃：宁可剥离 sameSite（退回默认策略），
    // 也不擅自把 cookie 改成 secure（那会改变其可见范围）
    delete result.sameSite
  } else {
    result.sameSite = sameSite
  }

  return result
}

/** 列表：批量转换并丢弃无法使用的条目；非数组入参返回空数组。 */
export function toPlaywrightCookieList(cookies, options) {
  return (Array.isArray(cookies) ? cookies : [])
    .map((cookie) => toPlaywrightCookie(cookie, options))
    .filter(Boolean)
}
