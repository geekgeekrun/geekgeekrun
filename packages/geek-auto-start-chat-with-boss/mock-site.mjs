/**
 * 站点地址解析。
 *
 * 默认跑真实 BOSS 直聘；设置 `GEEKGEEKRUN_MOCK_BOSS_URL`
 * （例如 `http://127.0.0.1:5180`）后，脚本会把这个地址当作站点根，
 * 页面导航与各处「等某个 wapi 响应」的判断都改到本地 mock 服务上。
 *
 * 判断时同时接受真实域名：同一个进程里如果混着打开过真实页面，
 * 已注册的响应监听不会因为切到 mock 而失效。
 */
export const DEFAULT_BOSS_ORIGIN = 'https://www.zhipin.com'

function normalizeMockBaseUrl(raw) {
  const parsed = new URL(raw)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('GEEKGEEKRUN_MOCK_BOSS_URL 必须是 http(s) 地址')
  }
  const pathname = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${pathname}`
}

export function resolveBossSite(env = process.env) {
  const raw =
    typeof env?.GEEKGEEKRUN_MOCK_BOSS_URL === 'string'
      ? env.GEEKGEEKRUN_MOCK_BOSS_URL.trim()
      : ''

  let isMock = false
  let baseUrl = DEFAULT_BOSS_ORIGIN

  if (raw) {
    try {
      baseUrl = normalizeMockBaseUrl(raw)
      isMock = true
    } catch (err) {
      throw new Error(
        `GEEKGEEKRUN_MOCK_BOSS_URL 不是有效地址：${raw}（${err instanceof Error ? err.message : err}）`
      )
    }
  }

  const matches = (url, pathname) => {
    if (typeof url !== 'string' || typeof pathname !== 'string') return false
    return (
      url.startsWith(`${baseUrl}${pathname}`) ||
      url.startsWith(`${DEFAULT_BOSS_ORIGIN}${pathname}`)
    )
  }

  return {
    isMock,
    baseUrl,
    pageUrl(pathname) {
      return `${baseUrl}${pathname}`
    },
    isUrl: matches,
    isSamePage(url, pathname) {
      return matches(url, pathname)
    }
  }
}
