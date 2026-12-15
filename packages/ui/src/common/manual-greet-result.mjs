// A page transition or a readable HTTP response alone does not confirm a chat.
export function friendAddJobId(value) {
  try {
    const url = new URL(value)
    if (url.origin !== 'https://www.zhipin.com' || url.username || url.password ||
      url.pathname !== '/wapi/zpgeek/friend/add.json') return null
    const ids = url.searchParams.getAll('jobId')
    return ids.length === 1 && ids[0] ? ids[0] : null
  } catch { return null }
}

/** @returns {{status: 'sent'|'confirm-in-browser'|'failed'|'unconfirmed', message?: string}} */
export function classifyManualGreet(status, body) {
  if (!Number.isInteger(status) || status < 200 || status >= 300 || !body || typeof body !== 'object' || Array.isArray(body))
    return { status: 'unconfirmed', message: '未能确认BOSS的响应，请先在会话中核对' }
  const business = body.zpData && typeof body.zpData === 'object' ? body.zpData : {}
  const data = business.bizData && typeof business.bizData === 'object' ? business.bizData : {}
  const dialog = data.chatRemindDialog
  if (dialog && typeof dialog === 'object' && !Array.isArray(dialog))
    return { status: 'confirm-in-browser', message: typeof dialog.content === 'string' ? dialog.content : '' }
  if (body.code === 0 && (business.bizCode == null || business.bizCode === 0)) return { status: 'sent' }
  if (typeof body.code === 'number' && body.code !== 0)
    return { status: 'failed', message: typeof body.message === 'string' ? body.message : typeof data.toast === 'string' ? data.toast : '' }
  return { status: 'unconfirmed', message: '未能确认BOSS的响应，请先在会话中核对' }
}

/** @returns {Promise<{status: 'sent'|'confirm-in-browser'|'failed'|'unconfirmed', message?: string}>} */
export async function readManualGreetResponse(response) {
  try { return classifyManualGreet(response.status(), await response.json()) }
  catch { return { status: 'unconfirmed', message: '未能读取BOSS的响应，请先在会话中核对' } }
}

// The browser observer and the explicit action can see the same HTTP response.
// Share one write and never record a response that did not confirm the chat.
export function createGreetRecordOnce() {
  const pending = new WeakMap()
  return function recordOnce(response, write) {
    const existing = pending.get(response)
    if (existing) return existing
    const result = (async () => {
      if ((await readManualGreetResponse(response)).status !== 'sent') return false
      try { return (await write()) === true } catch { return false }
    })()
    pending.set(response, result)
    return result
  }
}

// Read the active browser session, never guess the account from old database rows.
export async function verifiedPageAccountId(page) {
  try {
    const id = await page.evaluate(async () => {
      if (location.origin !== 'https://www.zhipin.com') return null
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)
      try {
        const response = await fetch('/wapi/zpuser/wap/getUserInfo.json', {
          credentials: 'same-origin', signal: controller.signal
        })
        if (!response.ok) return null
        const result = await response.json()
        return result?.code === 0 ? result?.zpData?.encryptUserId : null
      } catch { return null }
      finally { clearTimeout(timer) }
    })
    return typeof id === 'string' && id.trim() ? id.trim() : null
  } catch { return null }
}
