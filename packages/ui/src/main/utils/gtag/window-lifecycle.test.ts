import { describe, expect, it, vi } from 'vitest'

const track = vi.hoisted(() => vi.fn())
vi.mock('./index', () => ({
  getUiAnalyticsClient: () => ({ track, enabled: true })
}))

import { trackWindowLifecycle } from './window-lifecycle'

describe('window 生命周期埋点', () => {
  it('窗口打开与关闭分别上报且只带固定类型与耗时', () => {
    let closeHandler: (() => void) | null = null
    const win = {
      once: vi.fn((event: string, handler: () => void) => {
        if (event === 'closed') closeHandler = handler
      })
    }
    trackWindowLifecycle(win as never, 'main')
    expect(track).toHaveBeenCalledWith('window_opened', { window_type: 'main' })
    closeHandler!()
    expect(track).toHaveBeenLastCalledWith(
      'window_closed',
      expect.objectContaining({ window_type: 'main', duration_ms: expect.any(Number) })
    )
    // 重复触发 closed 不重复上报
    closeHandler!()
    expect(track.mock.calls.filter(([name]) => name === 'window_closed')).toHaveLength(1)
  })
})
