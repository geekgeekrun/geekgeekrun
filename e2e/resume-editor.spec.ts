import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp, findWindow } from './fixtures/electron-app'
import { resolveTestChromiumPath, seedLastUsedBrowserRecord } from './fixtures/browser-runtime'
import { waitForGtagEvent } from './fixtures/analytics-events'

/**
 * 简历维护（ResumeEditor）E2E —— 纯本地，不触 BOSS、不出网。
 *
 * 覆盖：从「全局设置 → 简历维护」打开、填写保存写盘、重开回显、多简历草稿切换、
 * 未保存关闭守卫、文件导入（解析 IPC 打桩）。
 */

async function openResumeEditor(app: ElectronApplication, main: Page): Promise<Page> {
  await main.getByText('简历维护', { exact: true }).click()
  return findWindow(app, async (w) => w.url().includes('resumeEditor'), {
    message: '等待简历维护窗口出现'
  })
}

/** 按 el-form-item 的 label（或 AiTextField 自绘的 label）定位其输入框。 */
function fieldByLabel(win: Page, label: string) {
  return win
    .locator('.el-form-item', {
      has: win.locator('.el-form-item__label, .ai-text-field__label', { hasText: label })
    })
    .locator('input, textarea')
    .first()
}

/** 教育经历内部的字段：避开外层「教育经历」form-item 的 contains 匹配，按区块内顺序定位 */
const EDUCATION_FIELD_INDEX: Record<string, number> = { 学校: 0, 学历: 1, 就读时间: 2, 专业: 3 }

function educationFieldByLabel(win: Page, label: string) {
  const grid = win.locator('.resume-edu-grid').first()
  return grid
    .locator('.el-form-item')
    .nth(EDUCATION_FIELD_INDEX[label])
    .locator('input, textarea')
    .first()
}

function seedResume(runtimeDir: string, content: Record<string, unknown>) {
  fs.writeFileSync(
    path.join(runtimeDir, 'config', 'resumes.json'),
    JSON.stringify([
      {
        schemaVersion: 2,
        id: 'rs_seed',
        alias: '简历1',
        name: '简历1',
        createdAt: 1,
        updatedAt: 1,
        source: 'manual',
        content
      }
    ])
  )
}

test.describe('简历维护（非 BOSS）', () => {
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let main: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    const chromiumPath = resolveTestChromiumPath()
    if (chromiumPath) seedLastUsedBrowserRecord(runtimeDir, chromiumPath)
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

  test('窗口保留原生标题栏（macOS 非 modal 子窗口）', async () => {
    await openResumeEditor(app, main)
    const windowState = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((it) =>
        it.webContents.getURL().includes('resumeEditor')
      )
      return {
        title: win?.getTitle() ?? '',
        modal: win?.isModal() ?? null,
        hasParent: Boolean(win?.getParentWindow()),
        parentFocusable: win?.getParentWindow()?.isFocusable() ?? null
      }
    })
    expect(windowState.title).toContain('简历维护')
    expect(windowState.hasParent).toBe(true)
    if (process.platform === 'darwin') {
      // macOS 的 modal 子窗口是无标题栏的 sheet；简历窗口必须是非 modal 子窗口，
      // 再用父窗口遮罩模拟模态。
      expect(windowState.modal).toBe(false)
      expect(windowState.parentFocusable).toBe(false)
      await expect(main.getByTestId('modal-parent-blocker')).toBeVisible()
      await main.getByTestId('modal-parent-blocker').click()
      await expect
        .poll(() =>
          app.evaluate(({ BrowserWindow }) => {
            const focused = BrowserWindow.getFocusedWindow()
            return focused?.webContents.getURL().includes('resumeEditor') ?? false
          })
        )
        .toBe(true)
    } else {
      expect(windowState.modal).toBe(true)
    }
  })

  test('从全局设置打开 → 填写 → 保存写入新条目结构 → 重开回显', async () => {
    const editor = await openResumeEditor(app, main)
    await expect(editor.locator('.resume-empty')).toBeVisible()
    await editor.getByRole('button', { name: '新增简历' }).click()

    await fieldByLabel(editor, '姓名').fill('张三')
    await fieldByLabel(editor, '工作年限').fill('5 年')
    await fieldByLabel(editor, '期望职位').fill('前端工程师')
    await fieldByLabel(editor, '个人优势').fill('熟悉 Vue 与 Electron')
    await fieldByLabel(editor, '公司名称').fill('某科技公司')
    await fieldByLabel(editor, '项目名称').fill('某开源项目')

    await editor.getByRole('button', { name: '保存', exact: true }).click()
    // 内容不足（<800 字）时会弹“要继续保存吗”确认框；点“是的，继续保存”确认。
    await editor
      .getByRole('button', { name: '是的，继续保存' })
      .click({ timeout: 5_000 })
      .catch(() => {})
    await expect(editor.locator('.el-message', { hasText: '保存成功' })).toBeVisible({
      timeout: 10_000
    })
    // 保存后窗口保持打开
    await expect(editor.getByRole('button', { name: '保存', exact: true })).toBeVisible()

    const saved = readSavedResume()
    expect(Array.isArray(saved)).toBe(true)
    expect(saved).toHaveLength(1)
    expect(saved[0].id).toMatch(/^rs_/)
    expect(saved[0].alias).toBe('简历1')
    expect(saved[0].name).toBe('简历1')
    expect(saved[0].content.name).toBe('张三')
    expect(saved[0].content.workYearDesc).toBe('5 年')
    expect(saved[0].content.expectJob).toBe('前端工程师')
    expect(saved[0].content.geekWorkExpList[0].company).toBe('某科技公司')
    expect(saved[0].content.geekProjExpList[0].name).toBe('某开源项目')

    // 关闭后再打开 → 从首份简历回显
    const closed = editor.waitForEvent('close', { timeout: 15_000 })
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.webContents.getURL().includes('resumeEditor'))
        ?.close()
    })
    await closed
    const editor2 = await openResumeEditor(app, main)
    await expect(fieldByLabel(editor2, '姓名')).toHaveValue('张三')
    await expect(fieldByLabel(editor2, '期望职位')).toHaveValue('前端工程师')
  })

  test('底部不再有“取消”，只有“保存”与“恢复到上次保存的内容”', async () => {
    seedResume(runtimeDir, { name: '示例' })
    const editor = await openResumeEditor(app, main)
    const footer = editor.locator('footer')
    await expect(footer.getByRole('button', { name: '保存', exact: true })).toBeVisible()
    await expect(
      footer.getByRole('button', { name: '恢复到上次保存的内容', exact: true })
    ).toBeVisible()
    await expect(footer.getByRole('button', { name: '取消', exact: true })).toHaveCount(0)
  })

  test('布局：侧栏全高、操作间距统一、最外层无滚动条', async () => {
    seedResume(runtimeDir, { name: '示例' })
    const editor = await openResumeEditor(app, main)
    await fieldByLabel(editor, '姓名').fill('测试')

    const metrics = await editor.evaluate(() => {
      const item = document.querySelector('.resume-sidebar__item') as HTMLElement
      const icons = item.querySelectorAll('.resume-sidebar__icon')
      const sidebar = document.querySelector('.resume-sidebar') as HTMLElement
      const page = document.querySelector('.resume-editor-page') as HTMLElement
      const root = document.documentElement
      return {
        gap: getComputedStyle(item).gap,
        iconMarginLeft:
          icons.length > 1 ? getComputedStyle(icons[1] as HTMLElement).marginLeft : '',
        sidebarHeight: sidebar.getBoundingClientRect().height,
        pageHeight: page.getBoundingClientRect().height,
        overflowX: root.scrollWidth - root.clientWidth,
        overflowY: root.scrollHeight - root.clientHeight,
        bodyOverflow: getComputedStyle(document.body).overflow
      }
    })

    expect(metrics.gap).toBe('8px')
    expect(metrics.iconMarginLeft).toBe('0px')
    expect(Math.abs(metrics.sidebarHeight - metrics.pageHeight)).toBeLessThanOrEqual(1)
    expect(metrics.overflowX).toBeLessThanOrEqual(1)
    expect(metrics.overflowY).toBeLessThanOrEqual(1)
    expect(metrics.bodyOverflow).toBe('hidden')

  })

  test('最小宽度 960 下布局正常（截图留档）', async () => {
    seedResume(runtimeDir, {
      name: '示例',
      geekWorkExpList: [{ company: 'ACME', positionName: '前端' }],
      geekProjExpList: [{ name: '项目 A' }]
    })
    const editor = await openResumeEditor(app, main)
    await fieldByLabel(editor, '姓名').fill('测试')
    const offenders = await editor.evaluate(() => {
      const main = document.querySelector('.resume-main') as HTMLElement
      const rect = main.getBoundingClientRect()
      return Array.from(main.querySelectorAll('*'))
        .map((el) => {
          const r = el.getBoundingClientRect()
          return {
            tag: el.tagName,
            cls: String((el as HTMLElement).className).slice(0, 90),
            right: Math.round(r.right),
            width: Math.round(r.width),
            scrollWidth: (el as HTMLElement).scrollWidth
          }
        })
        .filter((item) => item.right > rect.right + 1 && item.width > 0)
        .slice(0, 15)
    })
    expect(offenders).toEqual([])
    await editor.screenshot({ path: 'test-results/resume-editor-1100.png' })
    await editor.evaluate(() =>
      document.querySelector('.ai-text-field')?.scrollIntoView({ block: 'center' })
    )
    await editor.waitForTimeout(200)
    await editor.screenshot({ path: 'test-results/resume-editor-ai-field.png' })
    await editor.evaluate(() =>
      document.querySelector('.resume-exp-row')?.scrollIntoView({ block: 'center' })
    )
    await editor.waitForTimeout(200)
    await editor.screenshot({ path: 'test-results/resume-editor-work-row.png' })

    const eduSection = editor.locator('.el-form-item', {
      has: editor.locator('.resume-section-label', { hasText: '教育经历' })
    })
    // 空状态：新增按钮在标签下方
    await editor.evaluate(() =>
      document.querySelector('.resume-section-label.is-empty')?.scrollIntoView({ block: 'center' })
    )
    await editor.waitForTimeout(200)
    await editor.screenshot({ path: 'test-results/resume-editor-education-empty.png' })
    await eduSection.getByRole('button', { name: '新增一条' }).click()
    await editor.evaluate(() =>
      document.querySelector('.resume-edu-grid')?.scrollIntoView({ block: 'center' })
    )
    await editor.waitForTimeout(200)
    await editor.screenshot({ path: 'test-results/resume-editor-education.png' })

    await editor.evaluate(() => document.querySelector('.resume-main')?.scrollTo?.(0, 0))
    await editor.waitForTimeout(200)

    // 宽窗口下 section label 仍必须是垂直摆放（在条目上方），不能与条目并排
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.webContents.getURL().includes('resumeEditor'))
        ?.setSize(1600, 900)
    })
    await editor.waitForTimeout(400)
    await editor.evaluate(() =>
      document.querySelector('.resume-exp-row')?.scrollIntoView({ block: 'center' })
    )
    await editor.waitForTimeout(200)
    const sectionLayout = await editor.evaluate(() => {
      const section = document.querySelector('.resume-section') as HTMLElement
      const label = section.querySelector('.resume-section-label') as HTMLElement
      const entry = section.querySelector('.resume-exp-row') as HTMLElement
      return {
        labelBottom: label.getBoundingClientRect().bottom,
        entryTop: entry.getBoundingClientRect().top
      }
    })
    expect(sectionLayout.entryTop).toBeGreaterThanOrEqual(sectionLayout.labelBottom - 1)

    const edgeLayout = await editor.evaluate(() => {
      const actions = Array.from(
        document.querySelectorAll('.resume-exp-actions .el-button')
      ) as HTMLElement[]
      const main = document.querySelector('.resume-main') as HTMLElement
      const mainRect = main.getBoundingClientRect()
      const mainStyle = getComputedStyle(main)
      const footerButtons = Array.from(
        document.querySelectorAll('.resume-footer .el-button')
      ) as HTMLElement[]
      const first = footerButtons[0]?.getBoundingClientRect()
      const last = footerButtons[footerButtons.length - 1]?.getBoundingClientRect()
      return {
        actionLefts: actions.map((button) => Math.round(button.getBoundingClientRect().left)),
        contentLeft: mainRect.left + parseFloat(mainStyle.paddingLeft),
        contentRight: mainRect.right - parseFloat(mainStyle.paddingRight),
        footerLeft: first?.left ?? 0,
        footerRight: last?.right ?? 0
      }
    })
    // 三个操作按钮必须在同一竖线上
    expect(new Set(edgeLayout.actionLefts).size).toBe(1)
    // 底部按钮区域与上方内容左右对齐、随窗口自适应
    expect(Math.abs(edgeLayout.footerLeft - edgeLayout.contentLeft)).toBeLessThanOrEqual(1)
    expect(Math.abs(edgeLayout.footerRight - edgeLayout.contentRight)).toBeLessThanOrEqual(1)

    await editor.screenshot({ path: 'test-results/resume-editor-1600-work.png' })

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.webContents.getURL().includes('resumeEditor'))
        ?.setSize(960, 700)
    })
    await editor.waitForTimeout(500)

    const metrics = await editor.evaluate(() => {
      const root = document.documentElement
      const sidebar = document.querySelector('.resume-sidebar') as HTMLElement
      const page = document.querySelector('.resume-editor-page') as HTMLElement
      return {
        overflowX: root.scrollWidth - root.clientWidth,
        overflowY: root.scrollHeight - root.clientHeight,
        sidebarHeight: sidebar.getBoundingClientRect().height,
        pageHeight: page.getBoundingClientRect().height
      }
    })
    expect(metrics.overflowX).toBeLessThanOrEqual(1)
    expect(metrics.overflowY).toBeLessThanOrEqual(1)
    expect(Math.abs(metrics.sidebarHeight - metrics.pageHeight)).toBeLessThanOrEqual(1)
    await editor.screenshot({ path: 'test-results/resume-editor-960.png' })
  })

  test('简历启用开关：切换立即写盘', async () => {
    seedResume(runtimeDir, {
      name: '张三',
      geekWorkExpList: [{ company: 'ACME' }],
      geekProjExpList: [{ name: '项目 A' }]
    })
    const editor = await openResumeEditor(app, main)
    const switchEl = editor.locator('.resume-sidebar__item').first().locator('.el-switch')
    await expect(switchEl).toHaveClass(/is-checked/)
    await editor.screenshot({ path: 'test-results/resume-editor-switch.png' })

    await switchEl.click()
    await expect(switchEl).not.toHaveClass(/is-checked/)
    await expect.poll(() => readSavedResume()[0].enabled, { timeout: 10_000 }).toBe(false)

    await switchEl.click()
    await expect(switchEl).toHaveClass(/is-checked/)
    await expect.poll(() => readSavedResume()[0].enabled, { timeout: 10_000 }).toBe(true)
  })

  test('删除最后一份简历：不自动新增，展示空态', async () => {
    seedResume(runtimeDir, {
      name: '张三',
      geekWorkExpList: [{ company: 'ACME' }],
      geekProjExpList: [{ name: '项目 A' }]
    })
    const editor = await openResumeEditor(app, main)
    const item = editor.locator('.resume-sidebar__item').first()
    await item.locator('.el-button').nth(1).click()
    await editor.getByRole('button', { name: '删除', exact: true }).click()

    await expect(editor.locator('.resume-empty')).toBeVisible({ timeout: 10_000 })
    await expect(editor.getByText('还没有简历')).toBeVisible()
    await expect(editor.locator('.resume-sidebar__item')).toHaveCount(0)
    await expect(editor.locator('.resume-footer')).toHaveCount(0)
    await expect.poll(() => readSavedResume().length, { timeout: 10_000 }).toBe(0)
    // 等确认框关闭动画结束再截图
    await expect(editor.locator('.el-message-box')).toHaveCount(0)
    await editor.waitForTimeout(300)
    await editor.screenshot({ path: 'test-results/resume-editor-empty.png' })
  })

  test('多简历：新增后出现蓝点，切换保留各自草稿', async () => {
    const editor = await openResumeEditor(app, main)
    await editor.getByRole('button', { name: '新增简历' }).click()
    await fieldByLabel(editor, '姓名').fill('第一份')
    await editor.getByRole('button', { name: '新增简历' }).click()

    const sidebarItems = editor.locator('.resume-sidebar__item')
    await expect(sidebarItems).toHaveCount(2)
    await expect(sidebarItems.nth(1)).toContainText('简历2')

    await fieldByLabel(editor, '姓名').fill('第二份')
    await expect(sidebarItems.nth(1).locator('.resume-sidebar__dot')).toBeVisible()

    // 切回第一份：草稿仍在
    await sidebarItems.nth(0).click()
    await expect(fieldByLabel(editor, '姓名')).toHaveValue('第一份')
    // 再切到第二份
    await sidebarItems.nth(1).click()
    await expect(fieldByLabel(editor, '姓名')).toHaveValue('第二份')
  })

  test('有未保存修改时关闭窗口 → 弹出三选一 → 放弃后重开回到上次保存的内容', async () => {
    seedResume(runtimeDir, { name: '旧名字', expectJob: '前端' })
    const editor = await openResumeEditor(app, main)
    await expect(fieldByLabel(editor, '姓名')).toHaveValue('旧名字')
    await fieldByLabel(editor, '姓名').fill('新名字')
    // 先等蓝点出现，确保渲染层已经算出 dirty，再触发关闭守卫
    await expect(editor.locator('.resume-sidebar__item.is-active .resume-sidebar__dot')).toBeVisible()

    // 从主进程关闭窗口，触发渲染层的未保存守卫
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.webContents.getURL().includes('resumeEditor'))
        ?.close()
    })

    const dialog = editor.locator('.el-dialog', { hasText: '有未保存的修改' })
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog.getByRole('button', { name: '放弃未保存的内容' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: '跳转到未保存的条目' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: '保存所有内容' })).toBeVisible()

    const closed = editor.waitForEvent('close', { timeout: 15_000 })
    await dialog.getByRole('button', { name: '放弃未保存的内容' }).click()
    await closed
    await expect(main.getByTestId('modal-parent-blocker')).toHaveCount(0)

    // 重开：草稿被丢弃，仍是上次保存的内容
    const editor2 = await openResumeEditor(app, main)
    await expect(fieldByLabel(editor2, '姓名')).toHaveValue('旧名字')
  })

  test('教育经历：新增后保存并重开回显', async () => {
    seedResume(runtimeDir, {
      name: '张三',
      geekWorkExpList: [{ company: 'ACME', positionName: '前端' }],
      geekProjExpList: [{ name: '项目 A' }]
    })
    const editor = await openResumeEditor(app, main)
    const educationItem = editor.locator('.el-form-item', {
      has: editor.locator('.resume-section-label', { hasText: '教育经历' })
    })
    // 没有条目时：新增按钮在标签下方
    await expect(educationItem.locator('.resume-section-label')).toHaveClass(/is-empty/)
    const emptyLayout = await educationItem.locator('.resume-section-label').evaluate((el) => {
      const label = el.querySelector('span')!.getBoundingClientRect()
      const button = el.querySelector('.el-button')!.getBoundingClientRect()
      return { labelBottom: label.bottom, buttonTop: button.top }
    })
    expect(emptyLayout.buttonTop).toBeGreaterThanOrEqual(emptyLayout.labelBottom)

    await educationItem.getByRole('button', { name: '新增一条' }).click()
    await expect(educationItem.locator('.resume-section-label')).not.toHaveClass(/is-empty/)
    await educationFieldByLabel(editor, '学校').fill('广州大学')
    await educationFieldByLabel(editor, '专业').fill('计算机科学与技术')

    // 只统一这两处：AI 字段头（项目业绩）与「在校经历」label 的上下间距
    const labelSpacing = await editor.evaluate(() => {
      const standard = document.querySelector(
        '.resume-inschool-item .el-form-item__label'
      ) as HTMLElement
      const ai = document.querySelector('.ai-text-field__head') as HTMLElement
      const s = getComputedStyle(standard)
      const a = getComputedStyle(ai)
      return {
        standardTop: s.marginTop,
        standardBottom: s.marginBottom,
        aiTop: a.marginTop,
        aiBottom: a.marginBottom
      }
    })
    expect(labelSpacing.aiTop).toBe(labelSpacing.standardTop)
    expect(labelSpacing.aiBottom).toBe(labelSpacing.standardBottom)

    await editor.getByRole('button', { name: '保存', exact: true }).click()
    await editor
      .getByRole('button', { name: '是的，继续保存' })
      .click({ timeout: 5_000 })
      .catch(() => {})
    await expect(editor.locator('.el-message', { hasText: '保存成功' })).toBeVisible({
      timeout: 10_000
    })

    const saved = readSavedResume()
    expect(saved[0].content.educationList[0]).toMatchObject({
      school: '广州大学',
      major: '计算机科学与技术'
    })

    // 关闭后再打开
    const closed = editor.waitForEvent('close', { timeout: 15_000 })
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.webContents.getURL().includes('resumeEditor'))
        ?.close()
    })
    await closed

    const editor2 = await openResumeEditor(app, main)
    await expect(educationFieldByLabel(editor2, '学校')).toHaveValue('广州大学')

    // 允许删除全部教育经历：删光后标签回到「新增按钮在下方」
    const educationItem2 = editor2.locator('.el-form-item', {
      has: editor2.locator('.resume-section-label', { hasText: '教育经历' })
    })
    await educationItem2.locator('.resume-exp-actions .el-button').nth(2).click()
    await expect(educationItem2.locator('.resume-section-label')).toHaveClass(/is-empty/)
    const emptyLayout2 = await educationItem2.locator('.resume-section-label').evaluate((el) => {
      const label = el.querySelector('span')!.getBoundingClientRect()
      const button = el.querySelector('.el-button')!.getBoundingClientRect()
      return { labelBottom: label.bottom, buttonTop: button.top }
    })
    expect(emptyLayout2.buttonTop).toBeGreaterThanOrEqual(emptyLayout2.labelBottom)
  })

  test('字段 AI：润色结果先预览，应用后回填', async () => {
    const editor = await openResumeEditor(app, main)
    await editor.getByRole('button', { name: '新增简历' }).click()
    await fieldByLabel(editor, '个人优势').fill('熟悉 Vue')
    await app.evaluate(({ ipcMain }) => {
      try {
        ipcMain.removeHandler('resume-editor:edit-field')
      } catch {
        // ignore
      }
      ipcMain.handle('resume-editor:edit-field', async () => ({
        text: '熟悉 Vue 与 Electron，具备丰富的桌面端开发经验'
      }))
    })

    const personalItem = editor.locator('.el-form-item', {
      has: editor.locator('.ai-text-field__label', { hasText: '个人优势' })
    })
    await personalItem.getByRole('button', { name: '润色' }).click()

    const dialog = editor.locator('.el-dialog', { hasText: '生成结果' })
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog.locator('textarea')).toHaveValue(
      '熟悉 Vue 与 Electron，具备丰富的桌面端开发经验'
    )
    await dialog.getByRole('button', { name: '应用' }).click()

    await expect(fieldByLabel(editor, '个人优势')).toHaveValue(
      '熟悉 Vue 与 Electron，具备丰富的桌面端开发经验'
    )
  })

  test('重命名立即写盘：无需点底部保存，也不留下未保存蓝点', async () => {
    seedResume(runtimeDir, {
      name: '张三',
      geekWorkExpList: [{ company: 'ACME' }],
      geekProjExpList: [{ name: '项目 A' }]
    })
    const editor = await openResumeEditor(app, main)
    await editor.getByTitle('设置别名').first().click()

    const box = editor.locator('.el-message-box')
    await expect(box).toBeVisible({ timeout: 10_000 })
    await box.locator('input').fill('新别名')
    await box.getByRole('button', { name: '保存', exact: true }).click()

    await expect(editor.locator('.resume-sidebar__item').first()).toContainText('新别名')
    await expect(editor.locator('.resume-sidebar__item').first().locator('.resume-sidebar__dot')).toHaveCount(0)
    await expect.poll(() => readSavedResume()[0].alias, { timeout: 10_000 }).toBe('新别名')
  })

  test('从文件导入：解析 IPC 打桩后生成新草稿并回填', async () => {
    const editor = await openResumeEditor(app, main)
    // 必须在窗口打开之后再打桩：窗口创建时会注册真实的解析 handler
    await app.evaluate(({ ipcMain }) => {
      const content = {
        name: '导入的人',
        expectJob: '前端工程师',
        geekWorkExpList: [{ company: '导入公司', positionName: '前端' }],
        geekProjExpList: [{ name: '导入项目' }],
        educationList: []
      }
      try {
        ipcMain.removeHandler('resume-library:parse-files')
      } catch {
        // ignore
      }
      ipcMain.handle('resume-library:parse-files', async () => ({
        content,
        warnings: [],
        fileNames: ['我的简历.md'],
        model: 'stub-model'
      }))
    })

    await editor.getByRole('button', { name: '从文件解析简历内容' }).click()
    await editor.locator('.import-dropzone__input').setInputFiles({
      name: '我的简历.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# 张三\n前端工程师')
    })
    await expect(editor.locator('.import-file__name', { hasText: '我的简历.md' })).toBeVisible()
    await editor.getByRole('button', { name: '开始解析' }).click()

    await expect(editor.locator('.resume-sidebar__item', { hasText: '我的简历' })).toBeVisible({
      timeout: 15_000
    })
    await expect(fieldByLabel(editor, '姓名')).toHaveValue('导入的人')
    await expect(editor.locator('.resume-sidebar__item.is-active .resume-sidebar__dot')).toBeVisible()
    const started = await waitForGtagEvent(runtimeDir, 'resume_import_started')
    expect(started.params.file_count).toBe(1)
    await waitForGtagEvent(runtimeDir, 'resume_imported')
  })
})
