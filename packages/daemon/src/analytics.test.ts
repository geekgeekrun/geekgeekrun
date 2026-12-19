import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  client: {
    enabled: true,
    track: vi.fn(),
    shutdown: vi.fn(async () => true),
    recordProcessExit: vi.fn()
  },
  createAnalyticsClient: vi.fn(),
  installNodeErrorHandlers: vi.fn(),
  setDefaultAnalyticsClient: vi.fn()
}))
vi.mock('@geekgeekrun/utils/analytics/client.mjs', () => ({
  createAnalyticsClient: mocks.createAnalyticsClient,
  installNodeErrorHandlers: mocks.installNodeErrorHandlers
}))
vi.mock('@geekgeekrun/utils/analytics/default-client.mjs', () => ({
  setDefaultAnalyticsClient: mocks.setDefaultAnalyticsClient
}))

import { getDaemonAnalytics, initDaemonAnalytics } from './analytics.js'

describe('daemon analytics 初始化', () => {
  it('以 daemon 角色初始化并注册为默认客户端', () => {
    mocks.createAnalyticsClient.mockReturnValue(mocks.client)
    const client = initDaemonAnalytics({ appVersion: '1.2.3' })
    expect(mocks.createAnalyticsClient).toHaveBeenCalledWith(
      expect.objectContaining({ appVersion: '1.2.3', processRole: 'daemon' })
    )
    expect(mocks.installNodeErrorHandlers).toHaveBeenCalledWith(
      mocks.client,
      expect.objectContaining({ source: 'daemon' })
    )
    expect(mocks.setDefaultAnalyticsClient).toHaveBeenCalledWith(mocks.client)
    expect(getDaemonAnalytics()).toBe(client)
    expect(initDaemonAnalytics({ appVersion: '9.9.9' })).toBe(client)
    expect(mocks.createAnalyticsClient).toHaveBeenCalledTimes(1)
  })
})
