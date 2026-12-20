import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { chromium } from '@playwright/test'
import { findChrome } from 'find-chrome-bin'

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
 * 解析一个**应用的浏览器自动检测本身会接受**的 Chrome 可执行文件路径。
 *
 * 与 resolveTestChromiumPath 的区别、以及为什么需要两个：
 * - 只需要「一个能跑起来的 Chromium」（自动开聊等用例，靠种子化 last-used-browser-record
 *   直接喂路径、绕过检测）→ 用 resolveTestChromiumPath，Playwright 自带的即可。
 * - 要验证**检测器自己**（本文件所在的浏览器助手用例）→ 必须喂它职责范围内的东西：
 *   用户经官方渠道安装的 Google Chrome。Chrome for Testing 不属于此列——用户不会手动装它，
 *   应用自管的那份也不走 find-chrome-bin（走 @puppeteer/browsers 的 computeExecutablePath）。
 *   实测喂 CfT 会被拒：其 `--version` 输出为 "Google Chrome for Testing 149.0.7827.55"，
 *   而 find-chrome-bin 的正则要求 "Google Chrome" 后紧跟三位数字，中间的 "for Testing" 使其
 *   不匹配 → isSuitableVersion 返回 false。该用例过去在 Windows 上能过纯属巧合：win32 分支读的是
 *   文件 VersionInfo，拼出来是 "Google Chrome 149.x"，"for Testing" 被抹掉了。
 *
 * 这里直接复用应用同款判定（find-chrome-bin + 同一个最低版本门槛）来取路径，
 * 因此用例聚焦于「检测到之后有没有正确落盘」这条端到端接线，而非版本字符串怎么解析。
 * 本机没有合格 Chrome 时返回 null —— 调用方应据此 skip。
 */
export async function resolveDetectableChromePath(): Promise<string | null> {
  // 与 findAndLocateUserInstalledChromiumExecutableSync 保持一致：主版本 + 1
  const min = readExpectChromiumMajorVersion() + 1
  const found = await findChrome({ min })
  return found?.executablePath && fs.existsSync(found.executablePath) ? found.executablePath : null
}

/**
 * 从源码读取 EXPECT_CHROMIUM_BUILD_ID 的主版本号。
 *
 * 为什么不 import：`packages/ui` 不是 `type: module`，Playwright 会按 CJS 加载那个 `.ts`
 * 源文件并在 `export` 处语法报错；转成默认导入/动态导入也绕不开。读源码可保持单一来源，
 * 解析不到时**直接抛错**——常量被改名时要立刻暴露，而不是让用例静默 skip。
 */
function readExpectChromiumMajorVersion(): number {
  const constantPath = path.resolve(process.cwd(), 'packages/ui/src/common/constant.ts')
  const source = fs.readFileSync(constantPath, 'utf-8')
  const matched = source.match(/EXPECT_CHROMIUM_BUILD_ID\s*=\s*['"](\d+)\./)
  if (!matched) {
    throw new Error(`无法从 ${constantPath} 解析 EXPECT_CHROMIUM_BUILD_ID`)
  }
  return Number(matched[1])
}

/**
 * 写入 <runtimeDir>/storage/last-used-browser-record（五行：可执行路径 / 展示名 /
 * CONFIG_VERSION=3 / 引擎 / 兼容等级），格式见
 * packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts。
 * 用于让自动开聊直接拿到浏览器、跳过版本门槛与助手窗口，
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
    `${executablePath}\n${label}\n3\nchromium\nuser-specified`
  )
}

/** 读取并解析 last-used-browser-record；不存在返回 null。 */
export function readLastUsedBrowserRecord(runtimeDir: string): {
  executablePath: string
  browser: string
  version: string
  engine: string
  compatibility: string
} | null {
  const p = path.join(runtimeDir, 'storage', 'last-used-browser-record')
  if (!fs.existsSync(p)) return null
  const [executablePath, browser, version, engine, compatibility] = fs
    .readFileSync(p, 'utf-8')
    .split('\n')
    .map((s) => s.trim())
  return { executablePath, browser, version, engine, compatibility }
}

/** 写入 <runtimeDir>/storage/boss-cookies.json。 */
export function seedBossCookies(runtimeDir: string, cookies: unknown): void {
  const dir = path.join(runtimeDir, 'storage')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'boss-cookies.json'), JSON.stringify(cookies))
}

/**
 * 统计**完整可执行路径**等于 executablePath 的正在运行进程数。
 * 按完整路径匹配（而非 basename），避免与用户系统里的 chrome.exe 混淆 ——
 * 只统计我们喂给应用的那个 Chromium 派生出的进程（Chrome 会派生多个子进程，
 * 运行中通常 >1，退出后为 0）。用于断言“浏览器进程起来/退出”。
 * 不支持的平台或出错返回 -1（调用方应跳过该断言）。
 */
export function countProcessesByExe(executablePath: string): number {
  try {
    if (process.platform === 'win32') {
      const image = path.basename(executablePath).replace(/'/g, "''")
      const full = executablePath.replace(/'/g, "''")
      const ps =
        `@(Get-CimInstance Win32_Process -Filter "Name='${image}'" | ` +
        `Where-Object { $_.ExecutablePath -ieq '${full}' }).Count`
      const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], {
        encoding: 'utf-8'
      })
      const n = Number((r.stdout || '').trim())
      return Number.isFinite(n) ? n : -1
    }
    // 只用 -f（BSD/macOS 的 pgrep 没有 -c，那是 Linux procps 的扩展；带 -c 会打印
    // usage 到 stderr、stdout 为空 → Number('') === 0 → 恒返回 0，进程明明在跑也数不到）。
    // 自己数行数，两个平台都成立。无匹配时 pgrep 退出码为 1 且 stdout 为空 → 0。
    const r = spawnSync('pgrep', ['-f', executablePath], { encoding: 'utf-8' })
    if (r.error) return -1
    return (r.stdout || '').split('\n').filter((line) => line.trim()).length
  } catch {
    return -1
  }
}
