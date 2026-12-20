import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  createIsolatedRuntimeDir,
  launchApp,
  closeApp
} from './fixtures/electron-app'
import { waitForGtagEvent } from './fixtures/analytics-events'
import {
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord
} from './fixtures/browser-runtime'

/**
 * 启动状态页：真实加载态、失败态、重试、强制重启与退出。
 *
 * 失败注入走 `GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE`（只在测试中使用）：
 * - `always`：每次拉起都失败，用来验证失败态与退出；
 * - `once`：第一次失败、重试成功，用来验证重试链路。
 *
 * 强制重启用「假进程 + 指向它的锁」制造真实的 unresponsive 场景。
 */

const FAILURE_ENV = 'GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE'

/**
 * 启动用例只关心启动链，不关心浏览器配置：如果环境里有 Playwright Chromium，
 * 种子化 last-used-browser-record，避免 pre-enter 阶段弹出浏览器助手窗口。
 */
function createRuntimeDir(): string {
  const runtimeDir = createIsolatedRuntimeDir()
  const chromiumPath = resolveTestChromiumPath()
  if (chromiumPath) {
    seedLastUsedBrowserRecord(runtimeDir, chromiumPath)
  }
  return runtimeDir
}

async function cleanup(app: Awaited<ReturnType<typeof launchApp>> | null, dir: string) {
  if (app) {
    await closeApp(app)
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    // Windows 上 sqlite/守护进程可能短暂占用文件
  }
}

test.describe('启动加载态与失败处理', () => {
  test('正常启动：先显示加载态，随后进入主界面', async () => {
    const runtimeDir = createRuntimeDir()
    const app = await launchApp(runtimeDir)
    try {
      const win = await app.firstWindow()
      await win.waitForLoadState('domcontentloaded')

      await expect(win.getByText('愿你薪想事成')).toBeVisible()
      await expect(win.locator('[data-testid="startup-loading"]')).toBeVisible()
      await win.waitForURL(/#\/main-layout/, { timeout: 30_000 })
      const ready = await waitForGtagEvent(runtimeDir, 'startup_ready')
      expect(ready.params).toEqual(
        expect.objectContaining({ elapsed_ms: expect.any(Number), was_slow: false })
      )
      await waitForGtagEvent(runtimeDir, 'process_started', (e) => e.params.process_role === 'ui')
      await waitForGtagEvent(runtimeDir, 'window_opened', (e) => e.params.window_type === 'main')
    } finally {
      await cleanup(app, runtimeDir)
    }
  })

  test('启动失败：展示原因与重试/退出，应用不退出', async () => {
    const runtimeDir = createRuntimeDir()
    const app = await launchApp(runtimeDir, { [FAILURE_ENV]: 'always' })
    try {
      const win = await app.firstWindow()
      await expect(win.locator('[data-testid="startup-error"]')).toBeVisible({
        timeout: 15_000
      })
      await expect(win.locator('[data-testid="startup-retry"]')).toBeVisible()
      await expect(win.locator('[data-testid="startup-quit"]')).toBeVisible()
      await expect(win.locator('[data-testid="startup-force-restart"]')).toHaveCount(0)
      expect(app.process().exitCode).toBeNull()
    } finally {
      await cleanup(app, runtimeDir)
    }
  })

  test('重试：once 注入下点击重试后进入主界面', async () => {
    const runtimeDir = createRuntimeDir()
    const app = await launchApp(runtimeDir, { [FAILURE_ENV]: 'once' })
    try {
      const win = await app.firstWindow()
      await expect(win.locator('[data-testid="startup-error"]')).toBeVisible({
        timeout: 15_000
      })
      await win.locator('[data-testid="startup-retry"]').click()
      await win.waitForURL(/#\/main-layout/, { timeout: 30_000 })
      const failed = await waitForGtagEvent(runtimeDir, 'startup_failed')
      expect(failed.params).toEqual(
        expect.objectContaining({
          reason: 'spawn-error',
          can_force: false,
          elapsed_ms: expect.any(Number)
        })
      )
      expect(failed.params).not.toHaveProperty('message')
      expect(failed.params).not.toHaveProperty('detail')
      await waitForGtagEvent(runtimeDir, 'startup_retry_clicked', (e) => e.params.reason === 'spawn-error')
      await waitForGtagEvent(runtimeDir, 'startup_ready')
    } finally {
      await cleanup(app, runtimeDir)
    }
  })

  test('退出：失败态点击退出后应用进程结束', async () => {
    const runtimeDir = createRuntimeDir()
    const app = await launchApp(runtimeDir, { [FAILURE_ENV]: 'always' })
    try {
      const win = await app.firstWindow()
      await expect(win.locator('[data-testid="startup-quit"]')).toBeVisible({
        timeout: 15_000
      })
      const closed = new Promise<void>((resolve) => app.once('close', () => resolve()))
      await win.locator('[data-testid="startup-quit"]').click()
      await Promise.race([
        closed,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('点击退出后应用未结束')), 15_000)
        )
      ])
    } finally {
      await cleanup(app, runtimeDir)
    }
  })

  test('强制重启：锁指向无响应的假进程时终止并恢复', async () => {
    const runtimeDir = createRuntimeDir()
    const dummy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore'
    })
    await new Promise((resolve) => setTimeout(resolve, 300))

    const lockDir = path.join(runtimeDir, 'run')
    fs.mkdirSync(lockDir, { recursive: true })
    fs.writeFileSync(
      path.join(lockDir, 'daemon.lock'),
      JSON.stringify({
        pid: dummy.pid,
        port: 1,
        token: 'x'.repeat(32),
        startedAt: Date.now(),
        version: 'e2e'
      })
    )

    const app = await launchApp(runtimeDir)
    try {
      const win = await app.firstWindow()
      await expect(win.locator('[data-testid="startup-error"]')).toBeVisible({
        timeout: 15_000
      })
      await expect(win.locator('[data-testid="startup-force-restart"]')).toBeVisible()

      await win.locator('[data-testid="startup-force-restart"]').click()
      const confirmBox = win.locator('.el-message-box')
      await expect(confirmBox).toBeVisible()
      await confirmBox.getByRole('button', { name: '强制重启' }).click()

      await win.waitForURL(/#\/main-layout/, { timeout: 30_000 })
      await expect
        .poll(() => {
          try {
            process.kill(dummy.pid!, 0)
            return true
          } catch {
            return false
          }
        })
        .toBe(false)
    } finally {
      if (dummy.pid) {
        try {
          process.kill(dummy.pid, 'SIGKILL')
        } catch {
          // 已经是终止后的状态
        }
      }
      await cleanup(app, runtimeDir)
    }
  })
})
