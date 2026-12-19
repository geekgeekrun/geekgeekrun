#!/usr/bin/env node
/**
 * 生成共享遥测凭证文件 packages/utils/analytics/credentials.generated.json。
 * 来源：VITE_APP_GTAG_MEASUREMENT_ID / VITE_APP_GTAG_API_SECRET（与既有 UI 发布流程一致）。
 * 文件写入 gitignore，不入库；未配置时写空值，客户端自动 no-op。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const target = path.join(root, 'packages/utils/analytics/credentials.generated.json')

function isUsable(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return Boolean(text) && !text.startsWith('<')
}

const measurementId = isUsable(process.env.VITE_APP_GTAG_MEASUREMENT_ID)
  ? process.env.VITE_APP_GTAG_MEASUREMENT_ID.trim()
  : ''
const apiSecret = isUsable(process.env.VITE_APP_GTAG_API_SECRET)
  ? process.env.VITE_APP_GTAG_API_SECRET.trim()
  : ''

fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, `${JSON.stringify({ measurementId, apiSecret }, null, 2)}\n`)
console.log(
  `[analytics] credentials generated (${measurementId && apiSecret ? 'configured' : 'empty/no-op'})`
)
