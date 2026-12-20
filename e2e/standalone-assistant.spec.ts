import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  createIsolatedRuntimeDir,
  launchStandaloneMode,
  launchApp,
  closeApp,
  countProcessesByRuntimeDir,
  waitForDaemonReady,
  spawnUiViaDaemon,
  findUiProcessByMode
} from './fixtures/electron-app'

/**
 * P5 独立助手模式 E2E（tasks 6.2 / 6.3 / 6.4 的子集）。
 *
 * 验证每个 --mode=xxx 独立启动后：
 *   1. 只出现助手窗口（无主设置窗口 / 无守护进程子进程）
 *   2. 窗口关闭后进程自行退出，不残留
 *
 * 前置：pnpm --filter geekgeekrun-ui build:unpack（打包产物）+ 桌面环境。
 */

const ASSISTANT_MODES = [
  { mode: 'cookieAssistant' as const, titleHint: /cookie|Cookie|登录|login/i },
  { mode: 'browserAssistant' as const, titleHint: /浏览器|browser|Chrome/i },
  { mode: 'llmConfig' as const, titleHint: /LLM|模型|API/i },
  { mode: 'resumeEditor' as const, titleHint: /简历|resume/i },
  { mode: 'messageBox' as const, titleHint: /.*/, needsParams: true }
]

test.describe('P5 独立助手模式', () => {
  for (const { mode, titleHint, needsParams } of ASSISTANT_MODES) {
    test(`${mode}：独立启动只出助手窗口，无主窗，关窗后进程退出`, async () => {
      const runtimeDir = createIsolatedRuntimeDir()
      let app
      try {
        const params = needsParams ? { type: 'info', message: `E2E test: ${mode}` } : undefined
        app = await launchStandaloneMode(runtimeDir, mode, params)

        // firstWindow() 自带等待：直到首个 BrowserWindow 创建完成（最多 30s）
        const win = await app!.firstWindow({ timeout: 30_000 })
        await win.waitForLoadState('domcontentloaded')

        // 断言：只有一个窗口（助手自身）——没有主设置窗口 + 没有守护进程子进程拉起来第二个
        expect(app!.windows().length).toBe(1)

        // 关窗
        await win.close()

        // 断言：进程自行退出（最多 10s）
        await expect
          .poll(() => {
            try {
              app!.process()
              return false // 进程还活着
            } catch {
              return true // ElectronApplication 抛 TypeError = 进程已断开
            }
          }, { timeout: 10_000, message: `等待 ${mode} 进程自行退出` })
          .toBe(true)

        // 断言：runtimeDir 下无残留进程
        const remaining = countProcessesByRuntimeDir(runtimeDir)
        expect(remaining).toBe(0)
      } finally {
        if (app) await closeApp(app)
        try {
          fs.rmSync(runtimeDir, { recursive: true, force: true })
        } catch {
          // 后台进程可能短暂占用，忽略
        }
      }
    })
  }

  test('6.2 cookieAssistant：进程树只含自身，没有守护进程子进程', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app
    try {
      app = await launchStandaloneMode(runtimeDir, 'cookieAssistant')
      const win = await app!.firstWindow({ timeout: 30_000 })
      await win.waitForLoadState('domcontentloaded')

      // 关键断言 1：独立助手模式**不拉起守护进程**——daemon.lock 文件不应存在
      const daemonLockPath = path.join(runtimeDir, 'run', 'daemon.lock')
      expect(fs.existsSync(daemonLockPath)).toBe(false)

      // 关键断言 2：进程树只含 Electron 自身子进程（主 + 渲染 + 可选 GPU/Crashpad/Utility），
      // 不应该有任何守护进程（守护进程是 detached spawn 的独立 Node 进程，不在 runtimeDir 命令行里）
      const totalBefore = countProcessesByRuntimeDir(runtimeDir)
      // Electron 至少会有 2 个进程（主 + 渲染），GPU/Crashpad/Utility 等是正常 helper
      expect(totalBefore).toBeGreaterThanOrEqual(2)
      // 超过 8 个就异常了——说明拉了不该有的进程（比如 Puppeteer/Browser）
      expect(totalBefore).toBeLessThanOrEqual(8)

      await win.close()
      await expect
        .poll(() => countProcessesByRuntimeDir(runtimeDir), {
          timeout: 10_000,
          message: '等待所有进程清理干净'
        })
        .toBe(0)
    } finally {
      if (app) await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })

  test('6.3 messageBox：param-file 参数正确渲染', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app
    try {
      app = await launchStandaloneMode(runtimeDir, 'messageBox', {
        type: 'error',
        message: '这是一个错误消息',
        detail: '详情内容：包含 "引号" 和 中文',
        buttons: ['知道了', '再看看']
      })

      const win = await app!.firstWindow({ timeout: 30_000 })
      await win.waitForLoadState('domcontentloaded')

      // 断言参数渲染：message 和 detail 文本应该出现在 DOM 中
      await expect(win.getByText('这是一个错误消息')).toBeVisible({ timeout: 5_000 })
      await expect(win.getByText(/详情内容/)).toBeVisible({ timeout: 5_000 })

      // 断言按钮存在
      await expect(win.getByRole('button', { name: '知道了' })).toBeVisible({ timeout: 5_000 })
      await expect(win.getByRole('button', { name: '再看看' })).toBeVisible({ timeout: 5_000 })

      // 断言：内容铺满整个窗口，没有灰底、外边距、圆角或投影；按钮贴住窗口底部
      const layout = await win.evaluate(() => {
        const outer = document.querySelector('.messagebox')
        const inner = document.querySelector('.messagebox__inner')
        const buttons = document.querySelector('.messagebox__buttons')
        if (
          !(outer instanceof HTMLElement) ||
          !(inner instanceof HTMLElement) ||
          !(buttons instanceof HTMLElement)
        ) {
          return null
        }
        const outerStyle = getComputedStyle(outer)
        const innerStyle = getComputedStyle(inner)
        const innerRect = inner.getBoundingClientRect()
        const buttonsRect = buttons.getBoundingClientRect()
        return {
          outerBackground: outerStyle.backgroundColor,
          innerBackground: innerStyle.backgroundColor,
          x: innerRect.x,
          y: innerRect.y,
          width: innerRect.width,
          height: innerRect.height,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          buttonsBottomGap: window.innerHeight - buttonsRect.bottom,
          borderRadius: innerStyle.borderRadius,
          boxShadow: innerStyle.boxShadow
        }
      })
      expect(layout).not.toBeNull()
      expect(layout!.outerBackground).toBe('rgb(255, 255, 255)')
      expect(layout!.innerBackground).toBe('rgb(255, 255, 255)')
      expect(layout!.x).toBe(0)
      expect(layout!.y).toBe(0)
      expect(layout!.width).toBe(layout!.viewportWidth)
      expect(Math.abs(layout!.height - layout!.viewportHeight)).toBeLessThanOrEqual(1)
      expect(layout!.borderRadius).toBe('0px')
      expect(layout!.boxShadow).toBe('none')
      // 底部 padding 16px：按钮行底边到窗口底边应落在这个区间
      expect(layout!.buttonsBottomGap).toBeGreaterThanOrEqual(10)
      expect(layout!.buttonsBottomGap).toBeLessThanOrEqual(20)
      await win.screenshot({ path: path.join('test-results', 'messagebox-standalone.png') })

      // 断言：只有一个窗口
      expect(app!.windows().length).toBe(1)

      // 点按钮关闭 → 进程退出
      await win.getByRole('button', { name: '知道了' }).click()
      await expect
        .poll(() => {
          try {
            app!.process()
            return false
          } catch {
            return true
          }
        }, { timeout: 10_000, message: '等待 messageBox 进程自行退出' })
        .toBe(true)
    } finally {
      if (app) await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })
})

// #region 6.4 / 6.5 daemon 集成：daemon 通过 POST /api/ui-requests 拉起独立 UI 进程

/**
 * 6.4 / 6.5 端到端链路验证：
 *   Electron 主进程 → spawn daemon 子进程（daemon 跑在 Electron 里，能 spawn UI）
 *   → HTTP POST /api/ui-requests → daemon spawn 独立 UI 子进程
 *   → 验证 UI 进程确实被 spawn 出来
 *   → 杀 UI 进程（模拟用户关闭 / orphan 处置）
 *   → daemon 回传 exitCode 给调用方
 */
test.describe('P5 daemon 集成：POST /api/ui-requests spawn 独立 UI', () => {
  /**
   * 这一组是 **Windows 专项**，在其它平台上自动跳过。
   *
   * 原因不是环境限制，而是用例本身依赖两个只在 Windows 上有实现的东西：
   *   - `findUiProcessByMode()` 的实现第一行就是 `if (process.platform !== 'win32') return []`
   *     ——在 macOS/Linux 上它恒返回空数组，用例里那句 15s 轮询「等 daemon spawn 出
   *     UI 进程」于是必然超时；
   *   - 用例用 `taskkill /PID /T /F` 杀 UI 进程，这是 Windows 命令。
   *
   * 这里必须按平台条件 skip，不能无条件 skip：否则即使在 Windows 上也不会执行。
   * Windows 上会真正运行这些用例，这正是「Windows 专项」待验证的内容。
   */
  test.skip(
    process.platform !== 'win32',
    'Windows 专项：findUiProcessByMode 与 taskkill 只在 Windows 上有实现'
  )

  test('6.4 daemon 拉起独立 messageBox 子进程，回传 exitCode', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: any
    try {
      app = await launchApp(runtimeDir)

      const ep = await waitForDaemonReady(runtimeDir, 45_000)
      expect(ep.pid).toBeGreaterThan(0)

      const pending = spawnUiViaDaemon(ep, 'messageBox', {
        type: 'error',
        message: 'E2E daemon 集成测试',
        detail: '这是一个由 daemon POST 拉起的 messageBox',
        buttons: ['知道了', '取消']
      })
      // 若后面某条断言先失败，finally 会关掉应用并让这个请求 reject；先挂一个
      // 空 catch 免得它变成 unhandled rejection，把真正的失败原因盖掉。
      pending.catch(() => {})

      // expect.poll 只做断言、不返回轮询值，目标值要自己接出来。
      let uiPids: number[] = []
      await expect
        .poll(
          () => {
            uiPids = findUiProcessByMode(ep.pid, 'messageBox')
            return uiPids.length
          },
          { timeout: 15_000, message: '等待 daemon spawn messageBox 进程' }
        )
        .toBeGreaterThan(0)

      spawnSync('taskkill', ['/PID', String(uiPids[0]), '/T', '/F'], { stdio: 'ignore' })

      const result = await pending
      expect(result).toBeDefined()

      await expect
        .poll(() => findUiProcessByMode(ep.pid, 'messageBox').length, {
          timeout: 10_000,
          message: '等待 messageBox 进程完全退出'
        })
        .toBe(0)
    } finally {
      if (app) await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })

  test('6.5 daemon 拉起独立 cookieAssistant 子进程，回传 exitCode', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: any
    try {
      app = await launchApp(runtimeDir)

      const ep = await waitForDaemonReady(runtimeDir, 45_000)
      expect(ep.pid).toBeGreaterThan(0)

      const pending = spawnUiViaDaemon(ep, 'cookieAssistant', {})
      // 若后面某条断言先失败，finally 会关掉应用并让这个请求 reject；先挂一个
      // 空 catch 免得它变成 unhandled rejection，把真正的失败原因盖掉。
      pending.catch(() => {})

      // expect.poll 只做断言、不返回轮询值，目标值要自己接出来。
      let uiPids: number[] = []
      await expect
        .poll(
          () => {
            uiPids = findUiProcessByMode(ep.pid, 'cookieAssistant')
            return uiPids.length
          },
          { timeout: 15_000, message: '等待 daemon spawn cookieAssistant 进程' }
        )
        .toBeGreaterThan(0)

      spawnSync('taskkill', ['/PID', String(uiPids[0]), '/T', '/F'], { stdio: 'ignore' })

      const result = await pending
      expect(result).toBeDefined()

      await expect
        .poll(() => findUiProcessByMode(ep.pid, 'cookieAssistant').length, {
          timeout: 10_000,
          message: '等待 cookieAssistant 进程完全退出'
        })
        .toBe(0)
    } finally {
      if (app) await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })
})

test.describe('P5 daemon 集成（不限平台）', () => {
  // 这一条与上面那组不同：它不碰 findUiProcessByMode，也不用 taskkill，
  // 只断言 daemon 对非法 mode 的拒绝行为，因此在所有平台上都该跑。
  test('6.4b daemon 拒绝非法 mode（HTTP 400）', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: any
    try {
      app = await launchApp(runtimeDir)

      const ep = await waitForDaemonReady(runtimeDir, 45_000)

      // daemon 不会 spawn 一个不存在的 mode——应该抛错或返回 4xx
      await expect(
        spawnUiViaDaemon(ep, 'nonexistentMode_xyz', {})
      ).rejects.toThrow()
    } finally {
      if (app) await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })
})

// #endregion
