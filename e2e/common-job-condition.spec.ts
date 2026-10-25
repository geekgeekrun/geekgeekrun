import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp, findWindow } from './fixtures/electron-app'

/**
 * 通用职位条件配置（CommonJobConditionConfig）E2E —— 纯本地，不触 BOSS、不出网。
 *
 * 该配置为独立模态窗口，经 common-job-condition-config IPC 打开；onMounted 经
 * fetch-config-file-content 回显；点“保存”→ save-common-job-condition-config 写入
 * config/common-job-condition-config.json 并关窗（expectCompanies 落盘为数组）。
 *
 * 说明：保存时窗口先于 common-job-condition-config-done 关闭，故触发用的
 * common-job-condition-config invoke 会 reject(USER_CANCELLED)，但文件确实写入、
 * 窗口确实关闭（功能等价于已保存），因此这里 fire-and-forget，只断言写盘与回显。
 *
 * 覆盖：打开 → 编辑期望公司/屏蔽公司 → 保存写盘 → 重开回显。
 */

const HASH = '#/commonJobConditionConfig'
const EXPECT_COMPANIES_PH = /任意公司都可以投递/
const BLOCK_COMPANY_PH = /不会被标记为不合适/

async function openConfigWindow(app: ElectronApplication, main: Page): Promise<Page> {
  // 只触发一次（fire-and-forget：保存会让该 invoke reject，忽略即可）
  await main.evaluate(() => {
    window.electron.ipcRenderer.invoke('common-job-condition-config').catch(() => {})
  })
  return findWindow(
    app,
    async (w) => (await w.evaluate(() => window.location.hash).catch(() => '')) === HASH,
    { message: '等待通用职位条件配置窗口出现' }
  )
}

test.describe('通用职位条件配置（非 BOSS）', () => {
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

  function readSaved() {
    return JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'common-job-condition-config.json'), 'utf-8')
    )
  }

  test('打开 → 编辑期望/屏蔽公司 → 保存写盘 → 重开回显', async () => {
    const win = await openConfigWindow(app, main)

    await win.getByPlaceholder(EXPECT_COMPANIES_PH).fill('字节跳动,腾讯')
    await win.getByPlaceholder(BLOCK_COMPANY_PH).fill('外包')

    const closed = win.waitForEvent('close', { timeout: 15_000 })
    await win.getByRole('button', { name: '保存' }).click()
    await closed

    // 写盘：expectCompanies 落盘为数组、屏蔽公司正则为字符串
    const saved = readSaved()
    expect(saved.expectCompanies).toEqual(['字节跳动', '腾讯'])
    expect(saved.blockCompanyNameRegExpStr).toBe('外包')

    // 重开回显：expectCompanies 以逗号拼接展示
    const win2 = await openConfigWindow(app, main)
    await expect(win2.getByPlaceholder(EXPECT_COMPANIES_PH)).toHaveValue('字节跳动,腾讯')
    await expect(win2.getByPlaceholder(BLOCK_COMPANY_PH)).toHaveValue('外包')
  })

  test('职位类型正则：从 BOSS 枚举生成并写盘', async () => {
    const win = await openConfigWindow(app, main)

    await win.getByRole('button', { name: '从 BOSS 职位类型生成' }).click()
    const dialog = win.getByRole('dialog', { name: '从 BOSS 职位类型生成正则' })
    await expect(dialog).toBeVisible()

    const frontendNode = dialog
      .locator('.el-tree-node__content')
      .filter({ hasText: /^前端\/移动开发$/ })
      .first()
    await expect(frontendNode).toBeVisible()
    await frontendNode.locator('label.el-checkbox').click()
    await expect(dialog.locator('textarea')).toHaveValue(/前端开发工程师/)

    await dialog.getByRole('button', { name: '应用到职位类型正则' }).click()
    await expect(dialog).toBeHidden()

    const typeField = win
      .locator('.el-form-item')
      .filter({ hasText: '职位类型正则（推荐填写，不区分大小写）' })
      .locator('textarea')
    await expect(typeField).toHaveValue(/前端开发工程师/)

    const closed = win.waitForEvent('close', { timeout: 15_000 })
    await win.getByRole('button', { name: '保存' }).click()
    await closed

    const saved = readSaved()
    expect(saved.expectJobTypeRegExpStr).toContain('前端开发工程师')
    expect(() => new RegExp(saved.expectJobTypeRegExpStr, 'im')).not.toThrow()
  })
})
