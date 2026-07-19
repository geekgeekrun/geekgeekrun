import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp, findWindow } from './fixtures/electron-app'

/**
 * 简历编辑器（ResumeEditor）E2E —— 纯本地，不触 BOSS、不出网。
 *
 * 简历编辑器是独立模态窗口，经 resume-edit IPC 打开（该 handler 同时动态注册
 * save-resume-content）。onMounted 时 invoke fetch-resume-content 回显；点“确定”
 * 校验通过后（内容 <800 字会弹“要继续保存吗”确认框）invoke save-resume-content →
 * 写入 config/resumes.json（[{ name:'默认简历', content }]）并关窗。
 *
 * 覆盖：打开 → 输入 → 保存写盘 → 重新打开回显。
 */

async function openResumeEditor(app: ElectronApplication, main: Page): Promise<Page> {
  // 只触发一次 resume-edit（fire-and-forget：其 promise 在保存/取消时才 settle）。
  // 切忌轮询里反复 invoke —— 每次都会新开一个编辑器窗口并重复注册 save-resume-content，
  // 导致点击的窗口与实际被关闭的窗口不是同一个。
  await main.evaluate(() => {
    window.electron.ipcRenderer.invoke('resume-edit').catch(() => {})
  })
  return findWindow(app, async (w) => (await w.getByText('简历编辑器').count()) > 0, {
    message: '等待简历编辑器窗口出现'
  })
}

/** 按 el-form-item 的 label 文案定位其输入框。 */
function fieldByLabel(win: Page, label: string) {
  return win
    .locator('.el-form-item', {
      has: win.locator('.el-form-item__label', { hasText: label })
    })
    .locator('input, textarea')
    .first()
}

test.describe('简历编辑器（非 BOSS）', () => {
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let main: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    app = await launchApp(runtimeDir)
    main = await app.firstWindow()
    await main.waitForLoadState('domcontentloaded')
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  function readSavedResume() {
    return JSON.parse(fs.readFileSync(path.join(runtimeDir, 'config', 'resumes.json'), 'utf-8'))
  }

  test('打开 → 填写 → 保存写入 resumes.json → 重开回显', async () => {
    const editor = await openResumeEditor(app, main)

    await fieldByLabel(editor, '姓名').fill('张三')
    await fieldByLabel(editor, '工作年限').fill('5 年')
    await fieldByLabel(editor, '期望职位').fill('前端工程师')
    await fieldByLabel(editor, '个人优势').fill('熟悉 Vue 与 Electron')
    // 默认带一条空的工作/项目经历，其“公司名称/项目名称”为必填，需填写否则“确定”校验拦截
    await fieldByLabel(editor, '公司名称').fill('某科技公司')
    await fieldByLabel(editor, '项目名称').fill('某开源项目')

    const closed = editor.waitForEvent('close', { timeout: 15_000 })
    await editor.getByRole('button', { name: '确定' }).click()
    // 内容不足（<800 字）时会弹“要继续保存吗”确认框；点“是的，继续保存”确认。
    // 若被判定为足够则直接保存关窗（该窗口已关闭，忽略点击异常）。
    await editor
      .getByRole('button', { name: '是的，继续保存' })
      .click({ timeout: 5_000 })
      .catch(() => {})
    await closed

    // 写盘断言
    const saved = readSavedResume()
    expect(Array.isArray(saved)).toBe(true)
    expect(saved[0].name).toBe('默认简历')
    expect(saved[0].content.name).toBe('张三')
    expect(saved[0].content.workYearDesc).toBe('5 年')
    expect(saved[0].content.expectJob).toBe('前端工程师')
    expect(saved[0].content.userDescription).toBe('熟悉 Vue 与 Electron')
    expect(saved[0].content.geekWorkExpList[0].company).toBe('某科技公司')
    expect(saved[0].content.geekProjExpList[0].name).toBe('某开源项目')

    // 重新打开 → onMounted fetch-resume-content 回显
    const editor2 = await openResumeEditor(app, main)
    await expect(fieldByLabel(editor2, '姓名')).toHaveValue('张三')
    await expect(fieldByLabel(editor2, '期望职位')).toHaveValue('前端工程师')
  })

  test('点“取消”关闭编辑器且不写盘', async () => {
    const editor = await openResumeEditor(app, main)
    const closed = editor.waitForEvent('close', { timeout: 15_000 })
    await editor.getByRole('button', { name: '取消' }).click()
    await closed
    expect(fs.existsSync(path.join(runtimeDir, 'config', 'resumes.json'))).toBe(false)
  })
})
