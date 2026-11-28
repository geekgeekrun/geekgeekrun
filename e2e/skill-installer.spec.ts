import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'

/**
 * 「安装/升级 AI Skill」。
 *
 * 隔离：技能根目录经 `GEEKGEEKRUN_SKILL_HOME` 指向临时目录，绝不动真实
 * `~/.trae*` / `~/.qoder*` / `~/.openclaw` / `~/.claude` / `~/.agents`；
 * 应用运行时仍走 fixture 的 GEEKGEEKRUN_HOME 隔离。
 */

const SKILLS = ['geekgeekrun', 'geekgeekrun-launch'] as const

function seedSkill(home: string, dataDir: string, name: string, version: string): void {
  const dir = path.join(home, dataDir, 'skills', name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\nversion: ${version}\n---\n\n# ${name}\n`,
    'utf8'
  )
}

function readVersion(home: string, dataDir: string, name: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(home, dataDir, 'skills', name, 'SKILL.md'), 'utf8')
    return raw.match(/^version:\s*(\S+)\s*$/m)?.[1] ?? null
  } catch {
    return null
  }
}

function prepareSkillHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-e2e-skill-home-'))
  // Trae CN：旧版本，入口应显示 NEW
  seedSkill(home, '.trae-cn', 'geekgeekrun', '0.9.0')
  seedSkill(home, '.trae-cn', 'geekgeekrun-launch', '0.9.0')
  fs.writeFileSync(
    path.join(home, '.trae-cn', 'skill-config.json'),
    JSON.stringify({ managedSkills: { existing: 'user_upload' } }),
    'utf8'
  )
  // Qoder CN：工具在，但没有 Skill（可选安装）
  fs.mkdirSync(path.join(home, '.qoder-cn'), { recursive: true })
  return home
}

async function launchWithSkillHome(
  runtimeDir: string,
  skillHome: string,
  extraEnv: Record<string, string> = {}
): Promise<{ app: ElectronApplication; win: Page }> {
  const app = await launchApp(runtimeDir, {
    GEEKGEEKRUN_SKILL_HOME: skillHome,
    ...extraEnv
  })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  await win.getByTestId('skill-installer-entry').waitFor()
  return { app, win }
}

test.describe('Skill 安装/升级', () => {
  test.describe.configure({ mode: 'serial' })
  let runtimeDir: string
  let skillHome: string
  let app: ElectronApplication
  let win: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    skillHome = prepareSkillHome()
    ;({ app, win } = await launchWithSkillHome(runtimeDir, skillHome))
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

  test('入口 NEW 标、可升级状态与升级/安装落盘', async () => {
    const entry = win.getByTestId('skill-installer-entry')
    await expect(entry).toContainText('安装/升级 AI Skill')
    await expect(entry).toContainText('NEW')

    await entry.getByRole('button', { name: '安装/升级 AI Skill' }).click()
    const dialog = win.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // Trae CN：可升级、带 NEW、勾选且不可取消
    const traeRow = dialog.getByTestId('skill-tool-trae-cn')
    await expect(traeRow).toContainText('可升级 v0.9.0 → v1.0.0')
    await expect(traeRow).toContainText('NEW')
    await expect(traeRow.locator('.el-checkbox')).toHaveClass(/is-checked/)
    await expect(traeRow.locator('.el-checkbox')).toHaveClass(/is-disabled/)

    // OpenClaw：未安装，可勾选
    const openclawRow = dialog.getByTestId('skill-tool-openclaw')
    await expect(openclawRow).toContainText('未检测到工具')
    await openclawRow.locator('label.el-checkbox').click()
    await expect(openclawRow.locator('.el-checkbox')).toHaveClass(/is-checked/)

    await dialog.getByRole('button', { name: '确认' }).click()
    await expect(dialog).toContainText('升级成功：Trae CN', { timeout: 20_000 })
    await expect(dialog).toContainText('安装成功：OpenClaw')

    for (const name of SKILLS) {
      expect(readVersion(skillHome, '.trae-cn', name)).toBe('1.0.0')
      expect(readVersion(skillHome, '.openclaw', name)).toBe('1.0.0')
    }
    const traeConfig = JSON.parse(
      fs.readFileSync(path.join(skillHome, '.trae-cn', 'skill-config.json'), 'utf8')
    )
    expect(traeConfig.managedSkills).toMatchObject({
      existing: 'user_upload',
      geekgeekrun: 'user_upload',
      'geekgeekrun-launch': 'user_upload'
    })

    // 结果确认关闭后，入口不再显示 NEW
    await dialog.getByRole('button', { name: '确认' }).click()
    await expect(dialog).toBeHidden()
    await expect(entry).not.toContainText('NEW')
  })
})

test.describe('Skill 安装可停止', () => {
  let runtimeDir: string
  let skillHome: string
  let app: ElectronApplication
  let win: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    skillHome = prepareSkillHome()
    ;({ app, win } = await launchWithSkillHome(runtimeDir, skillHome, {
      GEEKGEEKRUN_SKILL_INSTALL_DELAY_MS: '800'
    }))
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    for (const dir of [runtimeDir, skillHome]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
  })

  test('进度中停止后不再开始后续工具', async () => {
    await win.getByTestId('skill-installer-entry').getByRole('button').click()
    const dialog = win.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // 再勾选一个未安装工具，让队列里至少有 2 个
    const openclawRow = dialog.getByTestId('skill-tool-openclaw')
    await openclawRow.locator('label.el-checkbox').click()

    await dialog.getByRole('button', { name: '确认' }).click()
    await expect(dialog).toContainText(/正在为 .*升级 \(\d+\/\d+\)/)
    await dialog.getByRole('button', { name: '停止' }).click()

    await expect(dialog).toContainText('已停止', { timeout: 20_000 })
    expect(readVersion(skillHome, '.openclaw', 'geekgeekrun')).toBeNull()
    expect(readVersion(skillHome, '.trae-cn', 'geekgeekrun')).toBe('1.0.0')
  })
})
