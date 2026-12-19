import type { BrowserWindow } from 'electron'
import { getUiAnalyticsClient } from './index'

type WindowLike = Pick<BrowserWindow, 'once'> & { isDestroyed?: () => boolean }

/**
 * 为窗口上报 window_opened / window_closed 生命周期事件。
 * window_type 使用固定枚举值；不上报窗口标题或 URL。
 */
export function trackWindowLifecycle(win: WindowLike | null | undefined, windowType: string): void {
  if (!win) return
  const startedAt = Date.now()
  let closed = false
  try {
    const client = getUiAnalyticsClient()
    client.track('window_opened', { window_type: windowType })
    win.once?.('closed', () => {
      if (closed) return
      closed = true
      client.track('window_closed', {
        window_type: windowType,
        duration_ms: Math.max(0, Date.now() - startedAt)
      })
    })
  } catch {
    // 窗口生命周期埋点失败不影响窗口本身
  }
}
