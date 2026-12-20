import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import {
  createIsolatedRuntimeDir,
  launchApp,
  closeApp,
  findWindow
} from './fixtures/electron-app'
import {
  E2E_ANALYTICS_OUTPUT_FILE,
  expectGtagEvent,
  readGtagEventsForRuntime,
  waitForGtagEvent
} from './fixtures/analytics-events'
import { resolveTestChromiumPath, seedLastUsedBrowserRecord } from './fixtures/browser-runtime'

/**
 * 埋点 E2E：验证 gtag 在各进程里写入 JSONL 输出文件，并覆盖启动/窗口/
 * 配置页/筛选条件创作/OOBE 关闭等关键事件。
 *
 * 输出文件由 e2e/fixtures/electron-app.ts 通过 GEEKGEEKRUN_ANALYTICS_OUTPUT_FILE
 * 注入应用，UI 主进程、daemon、worker 继承同一路径；测试按 runtimeDir 对应的
 * session_id 过滤本轮应用的事件。
 */

const TEMPLATE_BOSS = path.resolve(
  'packages/geek-auto-start-chat-with-boss/default-config-file/boss.json'
)

test.describe('埋点 JSONL 输出与事件覆盖', () => {
  test('启动、窗口生命周期与配置页主要埋点写入 JSONL', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    fs.copyFileSync(TEMPLATE_BOSS, path.join(runtimeDir, 'config', 'boss.json'))
    const chromiumPath = resolveTestChromiumPath()
    if (chromiumPath) seedLastUsedBrowserRecord(runtimeDir, chromiumPath)

    const app = await launchApp(runtimeDir)
    try {
      const page = await app.firstWindow()
      await page.waitForLoadState('domcontentloaded')
      await page.waitForURL(/#\/main-layout/, { timeout: 30_000 })

      // —— 应用/进程生命周期 ——
      await waitForGtagEvent(runtimeDir, 'app_session_started', undefined, { timeout: 20_000 })
      await waitForGtagEvent(
        runtimeDir,
        'process_started',
        (event) => event.params.process_role === 'ui'
      )
      expect(
        expectGtagEvent(runtimeDir, 'process_started', (e) => e.params.process_role === 'ui')
          .params
      ).toEqual(
        expect.objectContaining({
          app_version: expect.any(String),
          platform: process.platform,
          schema_version: '2',
          session_id: expect.any(String)
        })
      )
      const opened = await waitForGtagEvent(
        runtimeDir,
        'window_opened',
        (event) => event.params.window_type === 'main'
      )
      expect(opened.params.process_role).toBe('ui')
      for (const name of [
        'bootstrap_mounted',
        'ui_ready',
        'app_state_snapshot',
        'page_view',
        'router_path_changed'
      ]) {
        await waitForGtagEvent(runtimeDir, name, undefined, { timeout: 20_000 })
      }

      // 进入配置页
      await page.evaluate(() => {
        window.location.hash = '#/main-layout/GeekAutoStartChatWithBoss'
      })
      await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible({
        timeout: 30_000
      })

      // —— Prompt 生成与回填（入口在 AI 匹配标签页）——
      await page.getByRole('tab', { name: 'AI匹配' }).click()
      await waitForGtagEvent(
        runtimeDir,
        'job_filter_match_type_changed',
        (event) => event.params.value === 'ai'
      )
      await page
        .getByRole('button', { name: '从当前字符串/正则匹配规则生成 Prompt' })
        .click()
      const promptDialog = page.getByRole('dialog', { name: 'Prompt 预览' })
      await expect(promptDialog).toBeVisible()
      await promptDialog.getByRole('button', { name: '应用到 Prompt' }).click()
      const generated = await waitForGtagEvent(runtimeDir, 'filter_prompt_generate_finished')
      expect(generated.params).toEqual(
        expect.objectContaining({ source: 'form', mode: 'local', warning: expect.any(Boolean) })
      )
      const applied = await waitForGtagEvent(runtimeDir, 'filter_prompt_preview_applied')
      expect(applied.params.source).toBe('form')

      // —— 筛选条件解读：成功与失败分类（入口在字符串/正则标签页）——
      await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
      await waitForGtagEvent(
        runtimeDir,
        'job_filter_match_type_changed',
        (event) => event.params.value === 'regex'
      )
      await app.evaluate(({ ipcMain }) => {
        try {
          ipcMain.removeHandler('filter-authoring:explain-filters')
        } catch {
          // ignore
        }
        ipcMain.handle('filter-authoring:explain-filters', async () => ({
          explanation: '测试解读结果',
          reasoning: '先看城市。'
        }))
      })
      await page.getByRole('button', { name: '使用大模型解读筛选条件' }).click()
      const explanationDialog = page.getByRole('dialog', { name: '筛选条件解读' })
      await expect(explanationDialog).toContainText('测试解读结果')
      expect(
        (await waitForGtagEvent(runtimeDir, 'filter_explanation_requested')).params.surface
      ).toBe('config')
      const success = await waitForGtagEvent(runtimeDir, 'filter_explanation_success')
      expect(success.params).toEqual(
        expect.objectContaining({
          surface: 'config',
          duration_ms: expect.any(Number),
          has_reasoning: true
        })
      )
      await explanationDialog.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(explanationDialog).toBeHidden()

      await app.evaluate(({ ipcMain }) => {
        try {
          ipcMain.removeHandler('filter-authoring:explain-filters')
        } catch {
          // ignore
        }
        ipcMain.handle('filter-authoring:explain-filters', async () => {
          throw new Error('EMPTY_EXPLANATION_REASONING_ONLY')
        })
      })
      await page.getByRole('button', { name: '使用大模型解读筛选条件' }).click()
      const failure = await waitForGtagEvent(
        runtimeDir,
        'filter_explanation_error',
        (event) => event.params.surface === 'config' && event.params.error_code === 'reasoning_only'
      )
      expect(failure.params).toEqual(
        expect.objectContaining({ surface: 'config', error_code: 'reasoning_only' })
      )
      expect(failure.params).not.toHaveProperty('message')
      await explanationDialog.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(explanationDialog).toBeHidden()

      // —— Prompt → 正则（打桩 IPC）——
      await app.evaluate(({ ipcMain }) => {
        try {
          ipcMain.removeHandler('filter-authoring:generate-rules')
        } catch {
          // ignore
        }
        ipcMain.handle('filter-authoring:generate-rules', async () => ({
          fields: { expectJobNameRegExpStr: '前端' },
          errors: [],
          reasoning: '先解析城市，再生成正则。'
        }))
      })
      await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
      const manualDialog = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
      await expect(manualDialog).toBeVisible()
      await manualDialog
        .locator('textarea[placeholder*="这里不知道怎么填"]')
        .fill('北京前端')
      await manualDialog.getByRole('button', { name: '生成规则' }).click()
      const rulesFinished = await waitForGtagEvent(runtimeDir, 'filter_rules_generate_finished', undefined, {
        timeout: 15_000
      })
      expect(rulesFinished.params).toEqual(
        expect.objectContaining({ field_count: 1, error_count: 0, has_reasoning: true })
      )
      const rulesDialog = page.getByRole('dialog', { name: '生成的正则/字符串预览' })
      await expect(rulesDialog).toBeVisible()
      await rulesDialog.getByRole('button', { name: '应用到表单' }).click()
      const rulesApplied = await waitForGtagEvent(runtimeDir, 'filter_rules_applied')
      expect(rulesApplied.params.field_count).toBeGreaterThanOrEqual(1)

      // —— 配置页新控件：薪资类型 / 匹配方式 / 使用简历 ——
      await page.locator('[data-salary-type="4"] .el-checkbox').click()
      const salaryToggled = await waitForGtagEvent(runtimeDir, 'expect_salary_type_toggled')
      expect(salaryToggled.params).toEqual(
        expect.objectContaining({ type: 4, checked: true })
      )
      await page.getByRole('tab', { name: 'AI匹配' }).click()
      const tabAi = await waitForGtagEvent(
        runtimeDir,
        'job_filter_match_type_changed',
        (event) => event.params.value === 'ai'
      )
      expect(tabAi.params.value).toBe('ai')
      await page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' }).click()
      const resumeToggled = await waitForGtagEvent(runtimeDir, 'job_filter_use_resume_toggled')
      expect(resumeToggled.params).toEqual(expect.objectContaining({ enabled: true }))
      await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
      await waitForGtagEvent(
        runtimeDir,
        'job_filter_match_type_changed',
        (event) => event.params.value === 'regex'
      )

      // —— 保存配置：清理后的参数 + 配置快照 ——
      await expect(async () => {
        await page.getByRole('button', { name: '仅保存配置' }).click()
        await expect(
          page.locator('.el-message', { hasText: '配置保存成功' }).first()
        ).toBeVisible({ timeout: 3_000 })
      }).toPass({ timeout: 20_000 })
      const saveClicked = await waitForGtagEvent(runtimeDir, 'save_config_clicked')
      expect(saveClicked.params).toEqual(
        expect.objectContaining({
          has_dingtalk_robot_token: expect.any(Boolean),
          has_expect_job_name_regex: true,
          has_expect_job_type_regex: expect.any(Boolean),
          has_expect_job_desc_regex: expect.any(Boolean),
          expect_companies_count: expect.any(Number)
        })
      )
      expect(saveClicked.params.has_custom_search_conditions).toBe(false)
      expect(saveClicked.params).not.toHaveProperty('expect_job_name_reg_exp_str')
      expect(saveClicked.params).not.toHaveProperty('expect_job_type_reg_exp_str')
      expect(saveClicked.params).not.toHaveProperty('expect_job_desc_reg_exp_str')
      await waitForGtagEvent(runtimeDir, 'config_saved')
      const snapshot = await waitForGtagEvent(
        runtimeDir,
        'app_state_snapshot',
        (event) =>
          event.params.salary_type_count === 2 && event.params.use_resume_for_ai === true
      )
      expect(snapshot.params).toEqual(
        expect.objectContaining({
          match_type: 'regex',
          salary_type_count: 2,
          has_expect_job_name_regex: true
        })
      )

      // 所有事件都带公共参数，且 JSONL 文件可逐行解析
      const events = readGtagEventsForRuntime(runtimeDir)
      expect(events.length).toBeGreaterThan(15)
      for (const event of events) {
        expect(event.timestamp_micros).toEqual(expect.any(Number))
        expect(event.params.session_id).toBeTruthy()
        expect(event.params.schema_version).toBe('2')
      }
      const names = new Set(events.map((event) => event.name))
      for (const expected of [
        'process_started',
        'app_session_started',
        'window_opened',
        'bootstrap_mounted',
        'ui_ready',
        'app_state_snapshot',
        'filter_prompt_generate_finished',
        'filter_prompt_preview_applied',
        'filter_explanation_requested',
        'filter_explanation_success',
        'filter_explanation_error',
        'filter_rules_generate_finished',
        'filter_rules_applied',
        'expect_salary_type_toggled',
        'job_filter_match_type_changed',
        'job_filter_use_resume_toggled',
        'save_config_clicked',
        'config_saved'
      ]) {
        expect(names.has(expected), `应包含事件 ${expected}`).toBe(true)
      }
      expect(fs.existsSync(E2E_ANALYTICS_OUTPUT_FILE)).toBe(true)
      const lines = fs
        .readFileSync(E2E_ANALYTICS_OUTPUT_FILE, 'utf-8')
        .split(/\r?\n/)
        .filter((line) => line.trim())
      expect(lines.length).toBeGreaterThan(0)
      expect(() => JSON.parse(lines[0])).not.toThrow()
    } finally {
      await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // 后台进程可能短暂占用
      }
    }
  })

  test('OOBE 关闭确认/跳过与窗口生命周期埋点', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    fs.rmSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag'), { force: true })
    fs.writeFileSync(path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag'), 'e2e')

    const app = await launchApp(runtimeDir)
    try {
      const mainWindow = await app.firstWindow()
      await mainWindow.waitForLoadState('domcontentloaded')
      const oobe = await findWindow(app, async (window) => window.url().includes('#/oobe'), {
        message: '等待首启配置向导窗口出现'
      })

      const opened = await waitForGtagEvent(runtimeDir, 'oobe_wizard_opened')
      expect(opened.params).toEqual(
        expect.objectContaining({
          source: 'startup',
          has_agreed_agreement: true,
          has_valid_boss_cookie: expect.any(Boolean)
        })
      )
      await waitForGtagEvent(
        runtimeDir,
        'oobe_screen_viewed',
        (event) => event.params.screen_key === 'welcome'
      )
      expect(
        (await waitForGtagEvent(runtimeDir, 'window_opened', (e) => e.params.window_type === 'oobe'))
          .params.window_type
      ).toBe('oobe')

      // 取消关闭（确认框点取消）保留向导
      await oobe.getByTestId('oobe-skip-onboarding').click()
      const confirmBox = oobe.locator('.el-message-box')
      await expect(confirmBox).toBeVisible()
      await confirmBox.getByRole('button', { name: '取消', exact: true }).click()
      const cancelled = await waitForGtagEvent(runtimeDir, 'oobe_close_confirm_cancelled')
      expect(cancelled.params).toEqual(
        expect.objectContaining({
          source: 'cancel_button',
          screen_key: 'welcome',
          step_key: 'welcome',
          step_index: 0
        })
      )

      // 再次点击并确认关闭（跳过向导）
      await oobe.getByTestId('oobe-skip-onboarding').click()
      await expect(confirmBox).toBeVisible()
      await confirmBox.getByRole('button', { name: '确认', exact: true }).click()
      const skipped = await waitForGtagEvent(runtimeDir, 'oobe_skipped')
      expect(skipped.params).toEqual(
        expect.objectContaining({
          source: 'cancel_button',
          screen_key: 'welcome',
          step_key: 'welcome',
          step_index: 0
        })
      )
      await waitForGtagEvent(runtimeDir, 'oobe_window_closed', (event) => event.params.completed === true)
      await waitForGtagEvent(runtimeDir, 'window_closed', (event) => event.params.window_type === 'oobe')
      await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })

      const events = readGtagEventsForRuntime(runtimeDir)
      const openCount = events.filter((e) => e.name === 'oobe_close_clicked').length
      expect(openCount).toBeGreaterThanOrEqual(2)
      for (const ev of events.filter((e) => e.name === 'oobe_close_clicked')) {
        expect(ev.params.source).toBe('cancel_button')
        expect(ev.params.screen_key).toBe('welcome')
      }
    } finally {
      await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })
})
