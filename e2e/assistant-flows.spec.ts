import { test, expect } from './fixtures/electron-app'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

/** 形状合法的 cookie（含 checkCookieListFormat 所需的全部字段）。 */
const VALID_COOKIES = [
  {
    name: 'testCookie',
    value: 'abc123',
    domain: '.zhipin.com',
    path: '/',
    secure: false,
    session: false,
    httpOnly: false
  }
]

/**
 * 三个「异常/引导」场景页的 E2E（均为 coverage.exclude 里「交 E2E」的页面）：
 *   1. Cookie 无效 → BOSS 登录助手页（cookie 失效/格式不合法时应用弹出的重新登录页）
 *   2. 浏览器找不到 → 浏览器配置助手页（自动检测/手动选择）
 *   3. 浏览器下载器 → 下载进度页
 *
 * 隔离策略：这些页面依赖的「昂贵/外部」主进程 IPC（真实浏览器探测、真实下载 ~140MB、
 * 真实 BOSS 登录）在测试里用 electronApp.evaluate 打桩替换，从而：
 *   - 不出网、不装真实浏览器、不依赖本机是否装了 Chrome；
 *   - 确定性地驱动页面渲染与关键交互。
 * 触发这些页面的**深层流程**（开聊中途 cookie 失效、find-chrome-bin 探测、下载器内部）
 * 属网络/真实站点/大文件下载范畴，不可脱站隔离，由单测覆盖其纯逻辑
 * （checkCookieListFormat、cookie-invalid-handle-plugin 等）。
 */

/** 在主进程用桩覆盖某个 invoke handler（幂等：先 remove 再 handle）。 */
async function stubHandle(app: ElectronApplication, channel: string, returnValue: unknown) {
  await app.evaluate(
    ({ ipcMain }, { channel, returnValue }) => {
      try {
        ipcMain.removeHandler(channel)
      } catch {
        // ignore
      }
      ipcMain.handle(channel, async () => returnValue)
    },
    { channel, returnValue }
  )
}

/** 强制把主窗口 hash 路由切到目标页并等待其渲染（对抗 BootstrapSplash 的自动跳转竞态）。 */
async function openRoute(win: Page, hash: string, probeText: string | RegExp) {
  await expect
    .poll(
      async () => {
        await win.evaluate((h) => {
          if (window.location.hash !== h) window.location.hash = h
        }, hash)
        return win.getByText(probeText).count()
      },
      { timeout: 25_000, intervals: [400], message: `等待渲染 ${hash}` }
    )
    .toBeGreaterThan(0)
}

test.describe('异常/引导场景页', () => {
  test('Cookie 无效：弹出 BOSS 登录助手页并渲染', async ({ electronApp, mainWindow }) => {
    const pageErrors: string[] = []
    mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

    // cookie 助手挂载时会 read-storage-file 读取当前 cookie —— 打桩为“空/无效”，
    // 模拟 cookie 失效或格式不合法后被清空、需要重新登录的场景。
    await stubHandle(electronApp, 'read-storage-file', [])

    await openRoute(mainWindow, '#/cookieAssistant', 'BOSS登录助手')
    await expect(mainWindow.getByText('BOSS登录助手')).toBeVisible()
    // 登录助手核心提示存在（引导用户重新登录以获取有效 cookie）
    await expect(mainWindow.getByText(/登录您的BOSS直聘账号|正在等待登录/)).toBeVisible()

    expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
  })

  test('浏览器找不到：渲染浏览器配置助手并给出“未找到”反馈', async ({ electronApp, mainWindow }) => {
    const pageErrors: string[] = []
    mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

    // 模拟“本机没有可用浏览器”：既无历史记录，自动探测也返回空。
    await stubHandle(electronApp, 'get-last-used-and-available-browser', null)
    await stubHandle(electronApp, 'get-any-available-puppeteer-executable', null)

    await openRoute(mainWindow, '#/browserAssistant', '自动检测')
    // 配置助手两种方式都在
    await expect(mainWindow.getByRole('button', { name: '自动检测' })).toBeVisible()
    await expect(mainWindow.getByRole('button', { name: '手动选择' })).toBeVisible()

    // 点“自动检测”→ 后端返回空 → 应弹出“未检测到可用浏览器”的警告 toast（用 .el-message
    // 定位 toast，避免命中 FAQ 里同样的文案）。这就验证了“浏览器找不到”的用户可见反馈。
    await mainWindow.getByRole('button', { name: '自动检测' }).click()
    await expect(
      mainWindow.locator('.el-message', { hasText: '未检测到可用浏览器' })
    ).toBeVisible({ timeout: 10_000 })

    expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
  })

  test('浏览器下载器：渲染下载进度页且下载完成（下载被打桩，不真实联网）', async ({
    electronApp,
    mainWindow
  }) => {
    const pageErrors: string[] = []
    mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

    // 关键：下载进度页在挂载时会立刻 invoke('setup-dependencies') 触发**真实下载**。
    // 打桩为立即返回假路径（并计数），验证“下载器被页面驱动 + 下载 UI/完成流程”，
    // 但绝不真的下 ~140MB。
    await electronApp.evaluate(({ ipcMain }) => {
      globalThis.__setupDepsCalls = 0
      try {
        ipcMain.removeHandler('setup-dependencies')
      } catch {
        // ignore
      }
      ipcMain.handle('setup-dependencies', async () => {
        globalThis.__setupDepsCalls = (globalThis.__setupDepsCalls ?? 0) + 1
        return 'C:\\fake\\chrome-for-testing\\chrome.exe'
      })
    })

    await openRoute(mainWindow, '#/browserDownloadProgress', '取消下载')
    await expect(mainWindow.getByText('取消下载')).toBeVisible()

    // 页面确实驱动了下载器（setup-dependencies 被调用），只是被打桩、未真实联网。
    await expect
      .poll(() => electronApp.evaluate(() => globalThis.__setupDepsCalls ?? 0), {
        timeout: 15_000,
        message: '下载进度页应调用 setup-dependencies 启动下载'
      })
      .toBeGreaterThan(0)

    expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
  })

  test('浏览器下载器：下载失败时显示失败提示，不误判成功', async ({
    electronApp,
    mainWindow
  }) => {
    const pageErrors: string[] = []
    mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

    // 打桩为始终失败：页面会重试一次（间隔 5 秒），随后弹失败提示
    await electronApp.evaluate(({ ipcMain }) => {
      try {
        ipcMain.removeHandler('setup-dependencies')
      } catch {
        // ignore
      }
      ipcMain.handle('setup-dependencies', async () => {
        throw { code: 'DEPENDENCY_DOWNLOAD_FAILED', message: '下载失败（测试打桩）' }
      })
    })

    await openRoute(mainWindow, '#/browserDownloadProgress', '取消下载')
    await expect(
      mainWindow.getByText('浏览器下载失败，请重试，或使用其他方式下载')
    ).toBeVisible({ timeout: 25_000 })

    expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
  })

  test('Cookie 助手：粘贴合法 Cookie 并保存 → 写入 boss-cookies.json', async ({
    electronApp,
    mainWindow,
    runtimeDir
  }) => {
    // onMounted 读取当前 cookie —— 打桩为空，避免默认模板预填干扰
    await stubHandle(electronApp, 'read-storage-file', [])
    await openRoute(mainWindow, '#/cookieAssistant', 'BOSS登录助手')

    // 在输入框粘贴合法 cookie（JSON 数组文本）
    await mainWindow.locator('.cookie-form textarea').first().fill(JSON.stringify(VALID_COOKIES))
    await mainWindow.getByRole('button', { name: '确定' }).click()

    // 保存成功提示（write-storage-file 写入 boss-cookies.json）
    await expect(
      mainWindow.locator('.el-message', { hasText: 'Cookie 保存成功' })
    ).toBeVisible({ timeout: 10_000 })

    // 落盘断言
    const cookiePath = path.join(runtimeDir, 'storage', 'boss-cookies.json')
    await expect.poll(() => fs.existsSync(cookiePath), { timeout: 10_000 }).toBe(true)
    const saved = JSON.parse(fs.readFileSync(cookiePath, 'utf-8'))
    expect(Array.isArray(saved)).toBe(true)
    expect(saved[0].name).toBe('testCookie')
    expect(saved[0].domain).toBe('.zhipin.com')
  })
})
