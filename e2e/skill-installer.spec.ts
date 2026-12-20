import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import { resolveTestChromiumPath, seedLastUsedBrowserRecord } from './fixtures/browser-runtime'
import { waitForGtagEvent } from './fixtures/analytics-events'

/**
 * 「Skill 安装管理」。
 *
 * 隔离：技能根目录经 `GEEKGEEKRUN_SKILL_HOME` 指向临时目录，绝不动真实
 * `~/.trae*` / `~/.qoder*` / `~/.openclaw` / `~/.claude` / `~/.agents`；
 * 应用运行时仍走 fixture 的 GEEKGEEKRUN_HOME 隔离。
 */

const SKILLS = ['geekgeekrun'] as const

function seedSkill(
  home: string,
  dataDir: string,
  name: string,
  version: string | null,
  managed = true
): void {
  const dir = path.join(home, dataDir, 'skills', name)
  fs.mkdirSync(dir, { recursive: true })
  const versionLine = version === null ? '' : `  version: "${version}"\n`
  const managedLine = managed ? '  geekgeekrun-managed: "true"\n' : ''
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\nmetadata:\n${versionLine}${managedLine}---\n\n# ${name}\n`,
    'utf8'
  )
}

function readVersion(home: string, dataDir: string, name: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(home, dataDir, 'skills', name, 'SKILL.md'), 'utf8')
    // metadata.version 是缩进的，也兼容旧的顶层写法与引号
    return raw.match(/^\s*version:\s*["']?([^"'\s]+)["']?\s*$/m)?.[1] ?? null
  } catch {
    return null
  }
}

function prepareSkillHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-e2e-skill-home-'))
  // Trae CN：旧版本 + 其它配置条目
  seedSkill(home, '.trae-cn', 'geekgeekrun', '0.9.0')
  fs.writeFileSync(
    path.join(home, '.trae-cn', 'skill-config.json'),
    // Trae CN 实际写出的配置带 UTF-8 BOM
    '\uFEFF' + JSON.stringify({ managedSkills: { existing: 'user_upload' }, keep: 1 }),
    'utf8'
  )
  // Qoder CN：已安装当前版本
  seedSkill(home, '.qoder-cn', 'geekgeekrun', '1.0.0')
  // Claude：同名文件有版本，但不是本程序写入（缺 managed 标记）→ 未识别
  seedSkill(home, '.claude', 'geekgeekrun', '2.0.0', false)
  // ChatGPT（~/.agents）：本程序安装但版本更高 → 应用过旧
  seedSkill(home, '.agents', 'geekgeekrun', '2.0.0')
  // Qoder：目录存在但没装本产品 Skill → 未安装，仍可打开目录
  fs.mkdirSync(path.join(home, '.qoder', 'skills'), { recursive: true })
  return home
}

test.describe('Skill 安装管理', () => {
  test.describe.configure({ mode: 'serial' })
  let runtimeDir: string
  let skillHome: string
  let app: ElectronApplication
  let win: Page

  const entry = () => win.locator('a', { hasText: 'Skill 安装管理' })
  const dialog = () => win.getByRole('dialog')
  const rowFor = (label: string) => dialog().locator('tbody tr').filter({ hasText: label })
  const rowForExact = (label: string) =>
    dialog().locator('tbody tr').filter({ has: win.getByText(label, { exact: true }) })

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    const chromiumPath = resolveTestChromiumPath()
    if (chromiumPath) seedLastUsedBrowserRecord(runtimeDir, chromiumPath)
    skillHome = prepareSkillHome()
    app = await launchApp(runtimeDir, { GEEKGEEKRUN_SKILL_HOME: skillHome })
    win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await entry().waitFor()
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    for (const dir of [runtimeDir, skillHome]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
        // Windows 上后台进程可能短暂占用
      }
    }
  })

  async function openDialog(): Promise<void> {
    await entry().click()
    await expect(dialog()).toBeVisible()
  }

  test('状态展示、行内升级/删除与 Trae 配置保留', async () => {
    await expect(entry()).toContainText('NEW')
    await openDialog()

    await expect(rowFor('Trae CN')).toContainText('可升级 v0.9.0 → v1.0.0')
    await expect(rowFor('Qoder CN')).toContainText('已安装 v1.0.0')
    await expect(rowFor('OpenClaw')).toContainText('未安装')
    await expect(rowFor('Claude')).toContainText('未识别')
    // 未安装但目录存在的 Qoder 也能打开目录
    await expect(rowForExact('Qoder')).toContainText('未安装')
    await expect(
      rowForExact('Qoder').getByRole('button', { name: '打开Skill目录' })
    ).toBeVisible()

    await expect(
      rowFor('Trae CN').getByRole('button', { name: '打开Skill目录' })
    ).toBeVisible()
    await expect(
      rowFor('OpenClaw').getByRole('button', { name: '打开Skill目录' })
    ).toHaveCount(0)
    await rowFor('Trae CN').getByRole('button', { name: '打开Skill目录' }).click()

    await rowFor('Trae CN').getByRole('button', { name: '升级' }).click()
    await expect(rowFor('Trae CN')).toContainText('已安装 v1.0.0', { timeout: 20_000 })
    for (const name of SKILLS) {
      expect(readVersion(skillHome, '.trae-cn', name)).toBe('1.0.0')
    }

    await rowFor('Trae CN').getByRole('button', { name: '删除' }).click()
    await expect(rowFor('Trae CN')).toContainText('未安装', { timeout: 20_000 })
    for (const name of SKILLS) {
      expect(fs.existsSync(path.join(skillHome, '.trae-cn', 'skills', name))).toBe(false)
    }
    const traeConfig = JSON.parse(
      fs.readFileSync(path.join(skillHome, '.trae-cn', 'skill-config.json'), 'utf8')
    )
    expect(traeConfig.keep).toBe(1)
    expect(traeConfig.managedSkills).toEqual({ existing: 'user_upload' })

    const scan = await waitForGtagEvent(runtimeDir, 'skill_installer_scan_finished')
    expect(scan.params).toEqual(
      expect.objectContaining({
        tool_count: expect.any(Number),
        installed_count: expect.any(Number),
        outdated_count: expect.any(Number),
        not_installed_count: expect.any(Number),
        unknown_count: expect.any(Number),
        app_outdated_count: expect.any(Number)
      })
    )
    await waitForGtagEvent(runtimeDir, 'skill_installer_open_dir_clicked', (e) => e.params.ok === true)
    await waitForGtagEvent(runtimeDir, 'skill_installer_action_clicked', (e) => e.params.action === 'install')
    await waitForGtagEvent(runtimeDir, 'skill_installer_action_finished', (e) => e.params.ok === true)
    await waitForGtagEvent(runtimeDir, 'skill_installer_action_clicked', (e) => e.params.action === 'delete')
  })

  test('全选、中间态与操作 toast', async () => {
    await openDialog()
    const header = dialog().locator('thead label.el-checkbox')
    const headerInput = dialog().locator('thead input[type="checkbox"]')
    const rowChecks = dialog().locator('tbody input[type="checkbox"]')
    await header.click()
    await expect.poll(async () => rowChecks.evaluateAll((els) => els.length)).toBeGreaterThan(0)
    const count = await rowChecks.count()
    for (let i = 0; i < count; i += 1) {
      await expect(rowChecks.nth(i)).toBeChecked()
    }

    await dialog().locator('tbody label.el-checkbox').first().click()
    await expect.poll(() => headerInput.evaluate((el) => (el as HTMLInputElement).indeterminate)).toBe(
      true
    )

    await header.click()
    await header.click()
    await expect(rowChecks.first()).not.toBeChecked()

    await rowFor('Trae CN').getByRole('button', { name: '升级' }).click()
    await expect(win.locator('.el-message--success', { hasText: '安装成功' })).toBeVisible({
      timeout: 20_000
    })
    await expect(rowFor('Trae CN')).toContainText('已安装 v1.0.0', { timeout: 20_000 })

    await rowFor('Trae CN').getByRole('button', { name: '删除' }).click()
    await expect(win.locator('.el-message--success', { hasText: '删除成功' })).toBeVisible({
      timeout: 20_000
    })
  })

  test('本地版本更高时降级覆盖需确认', async () => {
    await openDialog()
    await expect(rowFor('ChatGPT')).toContainText('本地版本更高 v2.0.0（应用过旧）')
    await expect(
      rowFor('ChatGPT').getByRole('button', { name: '下载新版应用' })
    ).toBeVisible()

    await rowFor('ChatGPT').getByRole('button', { name: '降级覆盖' }).click()
    const confirm = win.locator('.el-message-box')
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: '降级覆盖' }).click()

    await expect(rowFor('ChatGPT')).toContainText('已安装 v1.0.0', { timeout: 20_000 })
    for (const name of SKILLS) {
      expect(readVersion(skillHome, '.agents', name)).toBe('1.0.0')
    }
  })

  test('未识别需确认后安装', async () => {
    await openDialog()
    await rowFor('Claude').getByRole('button', { name: '安装' }).click()

    const confirm = win.locator('.el-message-box')
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: '继续' }).click()

    await expect(rowFor('Claude')).toContainText('已安装 v1.0.0', { timeout: 20_000 })
    expect(readVersion(skillHome, '.claude', 'geekgeekrun')).toBe('1.0.0')
  })

  test('滚动后表头复选框仍在表体之上', async () => {
    await openDialog()
    const wrap = dialog().locator('.skill-table-wrap')
    await wrap.evaluate((el) => {
      el.scrollTop = 160
    })
    await expect.poll(() => wrap.evaluate((el) => el.scrollTop)).toBeGreaterThan(100)

    const headerCheckbox = dialog().locator('thead .col-check')
    const box = await headerCheckbox.boundingBox()
    expect(box).not.toBeNull()

    const topmost = await win.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y)
        return el?.closest('thead') ? 'thead' : el?.closest('tbody') ? 'tbody' : 'other'
      },
      { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
    )
    expect(topmost).toBe('thead')
  })

  test('批量安装/重装/升级', async () => {
    await openDialog()

    // 勾选 OpenClaw（未安装）与 Qoder CN（已安装 → 重装）
    await rowFor('OpenClaw').locator('label.el-checkbox').click()
    await rowFor('Qoder CN').locator('label.el-checkbox').click()

    await dialog().getByTestId('skill-installer-batch-install').click()
    await expect(rowFor('OpenClaw')).toContainText('已安装 v1.0.0', { timeout: 20_000 })
    expect(readVersion(skillHome, '.openclaw', 'geekgeekrun')).toBe('1.0.0')
    expect(readVersion(skillHome, '.qoder-cn', 'geekgeekrun')).toBe('1.0.0')
    const batchClicked = await waitForGtagEvent(
      runtimeDir,
      'skill_installer_batch_action_clicked',
      (e) => e.params.action === 'install'
    )
    expect(batchClicked.params.tool_count).toBe(2)
    const batchFinished = await waitForGtagEvent(runtimeDir, 'skill_installer_batch_action_finished')
    expect(batchFinished.params).toEqual(
      expect.objectContaining({
        action: 'install',
        total: 2,
        success: expect.any(Number),
        failed: expect.any(Number)
      })
    )
  })
})
