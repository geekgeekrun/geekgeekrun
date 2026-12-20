import {
  createAnalyticsClient,
  installNodeErrorHandlers,
  type AnalyticsClient
} from '@geekgeekrun/utils/analytics/client.mjs'
import { setDefaultAnalyticsClient } from '@geekgeekrun/utils/analytics/default-client.mjs'

let daemonAnalytics: AnalyticsClient | null = null
let exitHookInstalled = false

export function initDaemonAnalytics({
  appVersion = '0.0.0'
}: { appVersion?: string } = {}): AnalyticsClient {
  if (daemonAnalytics) return daemonAnalytics
  daemonAnalytics = createAnalyticsClient({
    appVersion,
    processRole: 'daemon',
    strict: process.env.GEEKGEEKRUN_ANALYTICS_STRICT === '1'
  })
  setDefaultAnalyticsClient(daemonAnalytics)
  if (daemonAnalytics.enabled) {
    installNodeErrorHandlers(daemonAnalytics, { source: 'daemon' })
  }
  if (!exitHookInstalled) {
    exitHookInstalled = true
    process.once('exit', () => {
      try {
        daemonAnalytics?.recordProcessExit('normal')
      } catch {
        // 退出阶段不再抛错
      }
    })
  }
  return daemonAnalytics
}

export function getDaemonAnalytics(): AnalyticsClient {
  return daemonAnalytics ?? initDaemonAnalytics()
}
