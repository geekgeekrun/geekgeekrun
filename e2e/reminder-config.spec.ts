import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'

/**
 * 已读不回提醒器配置页 E2E —— 纯本地，不触发 BOSS 站内交互。
 * 覆盖 XMind「已读不回提醒器」非 BOSS 场景：渲染/字段回显、跟进话术切换、
 * 点“开始提醒”的**前置校验对话框**（在启动浏览器之前，简历有效性校验）。
 *
 * 说明：跟进间隔/时限现为 el-input-number（旧 XMind 的“输入字符 e 校验失败”已不适用）。
 */

const BASE_BOSS = {
  combineRecommendJobFilterType: 1,
  anyCombineRecommendJobFilter: {
    cityList: [],
    salaryList: [],
    experienceList: [],
    degreeList: [],
    scaleList: [],
    industryList: []
  },
  staticCombineRecommendJobFilterConditions: [],
  expectJobNameRegExpStr: '',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  fieldsForUseCommonConfig: {},
  jobSourceList: [{ type: 'expect', enabled: true }],
  autoReminder: {
    throttleIntervalMinutes: 10,
    rechatLimitDay: 21,
    rechatContentSource: 1,
    recentMessageQuantityForLlm: 8,
    rechatLlmFallback: 1,
    onlyRemindBossWithExpectJobType: true
  }
}

const HASH = '#/main-layout/ReadNoReplyReminder'
const LLM_OPTION = '由大语言模型（根据简历及当前聊天上下文）生成的内容'

test.describe('已读不回提醒器配置页（非 BOSS）', () => {
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let page: Page

  async function launch(autoReminderOverride: Record<string, unknown> = {}) {
    runtimeDir = createIsolatedRuntimeDir()
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify({
        ...BASE_BOSS,
        autoReminder: { ...BASE_BOSS.autoReminder, ...autoReminderOverride }
      })
    )
    app = await launchApp(runtimeDir)
    page = await app.firstWindow()
    await expect
      .poll(
        async () => {
          await page.evaluate((h) => {
            if (window.location.hash !== h) window.location.hash = h
          }, HASH)
          return page.getByRole('button', { name: '开始提醒' }).count()
        },
        { timeout: 30_000, intervals: [400], message: '等待提醒器配置页渲染' }
      )
      .toBeGreaterThan(0)
  }

  async function stubHandle(channel: string, returnValue: unknown) {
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

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  test('渲染 + 跟进间隔字段回显', async () => {
    await launch({ throttleIntervalMinutes: 15 })
    await expect(page.getByText('跟进间隔（分钟）')).toBeVisible()
    await expect(page.getByText('跟进时限（天）')).toBeVisible()
    await expect(page.getByRole('button', { name: '开始提醒' })).toBeVisible()

    // 回显：跟进间隔 el-input-number 值为 15（precision 1 → 15.0）
    const throttleInput = page.locator('.el-form-item', { hasText: '跟进间隔（分钟）' }).locator('input')
    await expect(throttleInput).toHaveValue(/15/)
  })

  test('跟进话术切换到“大语言模型”后出现相关配置区', async () => {
    await launch({ rechatContentSource: 1 })
    // 切到大语言模型生成
    await page.locator('label.el-radio', { hasText: LLM_OPTION }).first().click()
    // 出现“编辑简历”等 LLM 相关入口
    await expect(page.getByRole('button', { name: /编辑简历/ })).toBeVisible({ timeout: 10_000 })
  })

  test('点“开始提醒”：简历无效时弹出引导编辑简历对话框（校验发生在启动浏览器前）', async () => {
    await launch({ rechatContentSource: 2 })
    // 打桩：简历内容校验返回无效 → 必弹引导对话框
    await stubHandle('check-is-resume-content-valid', false)

    await page.getByRole('button', { name: '开始提醒' }).click()

    const box = page.locator('.el-message-box', { hasText: '简历内容无效' })
    await expect(box).toBeVisible({ timeout: 10_000 })
    await expect(box.getByRole('button', { name: '好的，去编辑我的简历' })).toBeVisible()
  })
})
