export const GA_ENDPOINT = 'https://www.google-analytics.com/mp/collect'
export const GA_DEBUG_ENDPOINT = 'https://www.google-analytics.com/debug/mp/collect'

export function toUserProperties(properties) {
  const result = {}
  for (const [key, value] of Object.entries(properties ?? {})) {
    if (value === undefined || value === null) continue
    result[key] = { value: String(value) }
  }
  return result
}

export function buildGaPayload({ clientId, userProperties, events }) {
  return {
    client_id: clientId,
    ...(userProperties && Object.keys(userProperties).length
      ? { user_properties: toUserProperties(userProperties) }
      : {}),
    events: events.map((event) => ({
      name: event.name,
      params: event.params,
      timestamp_micros: event.timestamp_micros
    }))
  }
}

/**
 * GA4 Measurement Protocol transport。
 * 返回 { ok, status, retryable }；网络异常直接抛出，由客户端按可重试处理。
 */
export function createGaTransport({
  measurementId,
  apiSecret,
  endpoint = GA_ENDPOINT,
  fetchImpl = globalThis.fetch,
  debug = false
} = {}) {
  const target = debug ? GA_DEBUG_ENDPOINT : endpoint
  const url = `${target}?measurement_id=${encodeURIComponent(
    measurementId ?? ''
  )}&api_secret=${encodeURIComponent(apiSecret ?? '')}`
  return {
    async send({ clientId, userProperties, events }) {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildGaPayload({ clientId, userProperties, events }))
      })
      const status = Number(response?.status ?? 0)
      const ok = Boolean(response?.ok ?? (status >= 200 && status < 300))
      return {
        ok,
        status,
        retryable: !ok && (status === 0 || status === 429 || status >= 500)
      }
    }
  }
}
