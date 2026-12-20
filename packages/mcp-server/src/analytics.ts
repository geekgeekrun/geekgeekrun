import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createAnalyticsClient,
  installNodeErrorHandlers,
  type AnalyticsClient
} from '@geekgeekrun/utils/analytics/client.mjs'
import { setDefaultAnalyticsClient } from '@geekgeekrun/utils/analytics/default-client.mjs'

let mcpAnalytics: AnalyticsClient | null = null
let exitHookInstalled = false

function resolvePackageVersion(): string {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, '..', 'package.json'), 'utf-8'))
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

export function getMcpAnalytics(): AnalyticsClient {
  if (mcpAnalytics) return mcpAnalytics
  mcpAnalytics = createAnalyticsClient({
    appVersion: resolvePackageVersion(),
    processRole: 'mcp',
    strict: process.env.GEEKGEEKRUN_ANALYTICS_STRICT === '1'
  })
  setDefaultAnalyticsClient(mcpAnalytics)
  if (mcpAnalytics.enabled) {
    installNodeErrorHandlers(mcpAnalytics, { source: 'mcp' })
  }
  if (!exitHookInstalled) {
    exitHookInstalled = true
    process.once('exit', () => {
      try {
        mcpAnalytics?.recordProcessExit('normal')
      } catch {
        // 退出阶段不再抛错
      }
    })
  }
  return mcpAnalytics
}
