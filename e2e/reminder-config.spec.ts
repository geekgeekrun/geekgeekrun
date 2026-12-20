import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp, findWindow } from './fixtures/electron-app'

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

  async function launch(
    autoReminderOverride: Record<string, unknown> = {},
    bossExtra: Record<string, unknown> = {},
    extraConfig: Record<string, unknown> = {}
  ) {
    runtimeDir = createIsolatedRuntimeDir()
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify({
        ...BASE_BOSS,
        ...bossExtra,
        autoReminder: { ...BASE_BOSS.autoReminder, ...autoReminderOverride }
      })
    )
    for (const [name, content] of Object.entries(extraConfig)) {
      fs.writeFileSync(path.join(runtimeDir, 'config', name), JSON.stringify(content))
    }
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

  test('进入页面即回显简历期望职位（无需先打开简历编辑器）', async () => {
    // 回归：fetch-resume-content 曾只在简历编辑器窗口创建时注册，
    // 从未打开过编辑器的用户进入本页会抛 "No handler registered for 'fetch-resume-content'"。
    await launch(
      { rechatContentSource: 2 },
      { expectJobTypeRegExpStr: '^(?:前端工程师)$' },
      { 'resumes.json': [{ name: '简历1', content: { expectJob: '前端工程师' } }] }
    )

    await expect(page.getByText('当前简历中填写的期望职位：前端工程师')).toBeVisible({
      timeout: 10_000
    })
    await expect(page.getByText('当前使用简历：简历1')).toBeVisible()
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

  test('跟进话术切换到“大语言模型”后出现相关配置区与编辑简历按钮', async () => {
    await launch({ rechatContentSource: 1 })
    // 切到大语言模型生成
    await page.locator('label.el-radio', { hasText: LLM_OPTION }).first().click()
    await expect(page.getByRole('button', { name: '编辑简历' })).toBeVisible({
      timeout: 10_000
    })
    await expect(
      page.getByText('多份简历可在左侧「全局设置 → 简历维护」中启用、切换、导入与重命名')
    ).toBeVisible()
  })

  test('点“编辑简历”打开简历维护窗口', async () => {
    await launch({ rechatContentSource: 2 })
    await expect(page.getByRole('button', { name: '编辑简历' })).toBeVisible()
    await page.screenshot({ path: 'test-results/reminder-resume-edit-entry.png' })
    await page.getByRole('button', { name: '编辑简历' }).click()
    const editor = await findWindow(app, async (w) => w.url().includes('resumeEditor'), {
      message: '等待简历维护窗口出现'
    })
    await expect(editor.locator('.resume-editor-page')).toBeVisible({ timeout: 10_000 })
    // 关闭编辑器窗口，主页面应保持可用（编辑简历的 invoke 在窗口关闭后才 resolve）
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('resumeEditor'))
        ?.close()
    })
    await expect(page.getByRole('button', { name: '开始提醒' })).toBeVisible()
  })

  test('点“开始提醒”：简历无效时弹出引导编辑简历对话框（校验发生在启动浏览器前）', async () => {
    await launch({ rechatContentSource: 2 }, {}, {
      'resumes.json': [
        {
          schemaVersion: 2,
          id: 'rs_invalid',
          alias: '简历1',
          name: '简历1',
            enabled: true,
          createdAt: 1,
          updatedAt: 1,
          source: 'manual',
          content: {
            name: '',
            geekWorkExpList: [{ company: '' }],
            geekProjExpList: [{ name: '' }]
          }
        }
      ]
    })
    // 打桩：简历内容校验返回无效 → 必弹引导对话框
    await stubHandle('check-is-resume-content-valid', false)

    await page.getByRole('button', { name: '开始提醒' }).click()

    const box = page.locator('.el-message-box', { hasText: '简历内容无效' })
    await expect(box).toBeVisible({ timeout: 10_000 })
    await expect(box.getByRole('button', { name: '好的，去编辑我的简历' })).toBeVisible()
  })

  test('催单页保存不替主配置完成共享迁移：保留开关与 configVersion 0', async () => {
    await launch({}, { configVersion: 0, fieldsForUseCommonConfig: { city: true } })

    await page.evaluate(() =>
      window.electron.ipcRenderer.invoke(
        'save-config-file-from-ui',
        JSON.stringify({ autoReminder: { throttleIntervalMinutes: 10 } })
      )
    )

    const boss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(boss.configVersion).toBe(0)
    expect(boss.fieldsForUseCommonConfig).toEqual({ city: true })
  })

  test('切到大模型后“还原默认提示词模板”写入 storage 模板文件', async () => {
    await launch({ rechatContentSource: 1 })
    const storageDir = path.join(runtimeDir, 'storage')
    const openTpl = path.join(storageDir, 'auto-reminder-open-message-template.md')
    const rechatTpl = path.join(storageDir, 'auto-reminder-resume-system-message-template.md')

    // 跟进话术切到“由大语言模型…”→ 出现“还原默认‘跟进话术’提示词模板”
    await page.locator('label.el-radio', { hasText: LLM_OPTION }).first().click()
    await page.getByRole('button', { name: /还原默认.*跟进话术.*提示词模板/ }).click()
    // rechat 模板落盘（overwrite-auto-remind-prompt-with-default 写入），且含简历占位符
    await expect.poll(() => fs.existsSync(rechatTpl), { timeout: 10_000 }).toBe(true)
    expect(fs.readFileSync(rechatTpl, 'utf-8')).toContain('__REPLACE_REAL_RESUME_HERE__')

    // 开场白话术切到“由大语言模型生成的内容”→ 出现“还原默认‘开场白话术’提示词模板”
    await page.locator('label.el-radio', { hasText: '由大语言模型生成的内容' }).first().click()
    await page.getByRole('button', { name: /还原默认.*开场白话术.*提示词模板/ }).click()
    // open 模板落盘
    await expect.poll(() => fs.existsSync(openTpl), { timeout: 10_000 }).toBe(true)
    expect(fs.readFileSync(openTpl, 'utf-8').length).toBeGreaterThan(20)
  })
})
