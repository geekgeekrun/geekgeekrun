import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))

/** 构建脚本生成的凭证文件路径（已 gitignore）。 */
export const GENERATED_CREDENTIALS_PATH = path.join(MODULE_DIR, 'credentials.generated.json')

export const ENV_MEASUREMENT_ID = 'GEEKGEEKRUN_GTAG_MEASUREMENT_ID'
export const ENV_API_SECRET = 'GEEKGEEKRUN_GTAG_API_SECRET'

function isUsable(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return Boolean(trimmed) && !trimmed.startsWith('<') && trimmed !== 'undefined' && trimmed !== 'null'
}

/**
 * 凭证解析：环境变量 > credentials.generated.json > 未配置（返回 null，客户端 no-op）。
 */
export function resolveCredentials({
  env = process.env,
  generatedPath = GENERATED_CREDENTIALS_PATH
} = {}) {
  const envId = env[ENV_MEASUREMENT_ID]
  const envSecret = env[ENV_API_SECRET]
  if (isUsable(envId) && isUsable(envSecret)) {
    return { measurementId: envId.trim(), apiSecret: envSecret.trim() }
  }
  try {
    if (fs.existsSync(generatedPath)) {
      const parsed = JSON.parse(fs.readFileSync(generatedPath, 'utf-8'))
      if (isUsable(parsed?.measurementId) && isUsable(parsed?.apiSecret)) {
        return { measurementId: parsed.measurementId.trim(), apiSecret: parsed.apiSecret.trim() }
      }
    }
  } catch {
    // 生成文件损坏/不可读时视为未配置
  }
  return null
}
