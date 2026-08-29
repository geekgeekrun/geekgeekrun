import type { IncomingMessage } from 'node:http'

/**
 * HTTP 与 WebSocket 握手**共用**同一份准入判定。
 *
 * 共用是有意的：两扇门若各写一遍，迟早会不一致，而不一致的那一侧就是缺口。
 */

export type AuthorizeResult = { ok: true } | { ok: false; status: 401 | 403; reason: string }

/**
 * 允许的来源。
 *
 * - 无 `Origin`：非浏览器客户端（Node / CLI / MCP）不发该头，放行；
 * - `file://` 与字面量 `null`：Electron 渲染层加载 `file://` 页面时的来源；
 * - 回环 http(s)：开发态 Vite，以及将来跑在浏览器里的 UI。
 *
 * 其余一律拒绝——令牌能挡住直接读取，挡不住 DNS rebinding 把攻击者页面伪装成同源。
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (origin === undefined || origin === '') {
    return true
  }
  if (origin === 'null' || origin.startsWith('file://')) {
    return true
  }
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false
  }
  return isLoopbackHostname(parsed.hostname)
}

/**
 * `Host` 必须是回环地址。
 *
 * 这是 DNS rebinding 的正面防线：攻击者把自己的域名解析到 127.0.0.1，浏览器
 * 发出的请求 `Host` 是那个域名而不是 127.0.0.1，据此即可拒绝。
 */
export function isAllowedHost(host: string | undefined): boolean {
  if (!host) {
    return false
  }
  // 去掉端口；IPv6 形如 [::1]:1234
  const hostname = host.startsWith('[')
    ? host.slice(1, host.indexOf(']'))
    : host.split(':')[0]
  return isLoopbackHostname(hostname)
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]'
  )
}

function extractBearerToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null
  }
  const [scheme, value] = authorization.split(' ')
  if (!value || scheme.toLowerCase() !== 'bearer') {
    return null
  }
  return value.trim()
}

/** 恒定时间比较，避免令牌被逐字符试探。 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export function authorizeRequest(
  headers: IncomingMessage['headers'],
  expectedToken: string,
  options: { requireToken?: boolean } = {}
): AuthorizeResult {
  const { requireToken = true } = options

  const host = typeof headers.host === 'string' ? headers.host : undefined
  if (!isAllowedHost(host)) {
    return { ok: false, status: 403, reason: 'HOST_NOT_ALLOWED' }
  }

  const origin = typeof headers.origin === 'string' ? headers.origin : undefined
  if (!isAllowedOrigin(origin)) {
    return { ok: false, status: 403, reason: 'ORIGIN_NOT_ALLOWED' }
  }

  if (!requireToken) {
    return { ok: true }
  }

  const authorization = typeof headers.authorization === 'string' ? headers.authorization : undefined
  const token = extractBearerToken(authorization)
  if (!token || !safeEqual(token, expectedToken)) {
    return { ok: false, status: 401, reason: 'TOKEN_INVALID' }
  }

  return { ok: true }
}
