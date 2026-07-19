import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { chromium } from '@playwright/test'

/**
 * 用户提供的非登录 cookie（仅 lastCity）。它的字段形状满足
 * packages/ui/src/common/utils/cookie.ts 的 checkCookieListFormat
 * （每项需含 name/value/domain/path/secure/session/httpOnly），因此把它作为
 * boss-cookies.json 种子可越过“cookie 格式门槛”，让自动开聊流程真正启动浏览器
 * 并注入 cookie —— 但因其非登录态，后续登录校验会失败（属预期，稳健用例不断言登录结果）。
 */
export const PROVIDED_BOSS_COOKIES: unknown[] = [
  {
    domain: '.zhipin.com',
    expirationDate: 1888993370.791389,
    hostOnly: false,
    httpOnly: false,
    name: 'lastCity',
    path: '/',
    sameSite: 'unspecified',
    secure: false,
    session: false,
    storeId: '0',
    value: '101010100',
    id: 7
  }
]

/**
 * 解析一个可用于喂给应用的真实 Chromium 可执行文件路径。
 * 用 Playwright 自带的 Chromium，避免下载/依赖系统 Chrome。
 * 返回 null 表示未安装（`npx playwright install chromium`）—— 调用方应据此 skip。
 */
export function resolveTestChromiumPath(): string | null {
  try {
    const p = chromium.executablePath()
    return p && fs.existsSync(p) ? p : null
  } catch {
    return null
  }
}

/**
 * 写入 <runtimeDir>/storage/last-used-browser-record（三行：可执行路径 / 展示名 /
 * CONFIG_VERSION=2），格式见 packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/
 * browser-history.ts。用于让自动开聊直接拿到浏览器、跳过版本门槛与助手窗口，
 * 使 start/stop 用例聚焦于生命周期而非浏览器解析。
 */
export function seedLastUsedBrowserRecord(
  runtimeDir: string,
  executablePath: string,
  label = 'Test Chromium'
): void {
  const dir = path.join(runtimeDir, 'storage')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'last-used-browser-record'),
    `${executablePath}\n${label}\n2`
  )
}

/** 读取并解析 last-used-browser-record；不存在返回 null。 */
export function readLastUsedBrowserRecord(
  runtimeDir: string
): { executablePath: string; browser: string; version: string } | null {
  const p = path.join(runtimeDir, 'storage', 'last-used-browser-record')
  if (!fs.existsSync(p)) return null
  const [executablePath, browser, version] = fs
    .readFileSync(p, 'utf-8')
    .split('\n')
    .map((s) => s.trim())
  return { executablePath, browser, version }
}

/** 写入 <runtimeDir>/storage/boss-cookies.json。 */
export function seedBossCookies(runtimeDir: string, cookies: unknown): void {
  const dir = path.join(runtimeDir, 'storage')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'boss-cookies.json'), JSON.stringify(cookies))
}

/**
 * 统计与 executablePath 同名（basename）的正在运行进程数。
 * 用于断言“浏览器进程起来/退出”。不支持的平台返回 -1（调用方应跳过该断言）。
 */
export function countProcessesByExe(executablePath: string): number {
  const image = path.basename(executablePath)
  try {
    if (process.platform === 'win32') {
      const r = spawnSync(
        'tasklist',
        ['/fi', `imagename eq ${image}`, '/nh', '/fo', 'csv'],
        { encoding: 'utf-8' }
      )
      const out = r.stdout || ''
      return out
        .split('\n')
        .filter((l) => l.toLowerCase().includes(image.toLowerCase())).length
    }
    const r = spawnSync('pgrep', ['-fc', image], { encoding: 'utf-8' })
    const n = Number((r.stdout || '').trim())
    return Number.isFinite(n) ? n : -1
  } catch {
    return -1
  }
}
