import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BUNDLED_SKILL_VERSION } from './bundled-skills'
import { deleteSkills, installSkills, requestSkillInstallCancel } from './install'
import { scanSkills } from './scan'
import { readSkillVersion } from './version'

let homes: string[] = []

function makeHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skill-install-'))
  homes.push(home)
  return home
}

function writeSkill(home: string, dataDir: string, name: string, version: string): void {
  const dir = path.join(home, dataDir, 'skills', name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\nmetadata:\n  version: "${version}"\n  geekgeekrun-managed: "true"\n---\n\n# old\n`,
    'utf8'
  )
}

function writeSkillWithoutVersion(home: string, dataDir: string, name: string): void {
  const dir = path.join(home, dataDir, 'skills', name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\nmetadata:\n  geekgeekrun-managed: "true"\n---\n\n# unknown\n`,
    'utf8'
  )
}

function readInstalled(home: string, dataDir: string, name: string): string | null {
  try {
    return readSkillVersion(
      fs.readFileSync(path.join(home, dataDir, 'skills', name, 'SKILL.md'), 'utf8')
    )
  } catch {
    return null
  }
}

afterEach(() => {
  for (const home of homes) {
    fs.rmSync(home, { recursive: true, force: true })
  }
  homes = []
})

describe('installSkills', () => {
  it('未安装 → 安装成功，写入两个 Skill', async () => {
    const home = makeHome()
    const results = await installSkills(['qoder-cn'], { home, delayMs: 0 })
    expect(results).toEqual([
      expect.objectContaining({ toolId: 'qoder-cn', action: 'install', status: 'success' })
    ])
    expect(readInstalled(home, '.qoder-cn', 'geekgeekrun')).toBe(BUNDLED_SKILL_VERSION)
    expect(readInstalled(home, '.qoder-cn', 'geekgeekrun-launch')).toBe(BUNDLED_SKILL_VERSION)
    expect(scanSkills({ home }).tools.find((tool) => tool.id === 'qoder-cn')?.status).toBe(
      'installed'
    )
  })

  it('旧版本 → 升级成功，并保留 Trae 配置里的其它条目', async () => {
    const home = makeHome()
    writeSkill(home, '.trae-cn', 'geekgeekrun', '0.9.0')
    writeSkill(home, '.trae-cn', 'geekgeekrun-launch', '0.9.0')
    fs.writeFileSync(
      path.join(home, '.trae-cn', 'skill-config.json'),
      JSON.stringify({ managedSkills: { other: 'user_upload' }, keep: 1 }),
      'utf8'
    )

    const results = await installSkills(['trae-cn'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ action: 'upgrade', status: 'success', previousVersion: '0.9.0' })
    expect(readInstalled(home, '.trae-cn', 'geekgeekrun')).toBe(BUNDLED_SKILL_VERSION)

    const config = JSON.parse(fs.readFileSync(path.join(home, '.trae-cn', 'skill-config.json'), 'utf8'))
    expect(config.keep).toBe(1)
    expect(config.managedSkills).toMatchObject({
      other: 'user_upload',
      geekgeekrun: 'user_upload',
      'geekgeekrun-launch': 'user_upload'
    })
  })

  it('Trae 配置带 UTF-8 BOM 时仍能解析并保留其它条目', async () => {
    const home = makeHome()
    writeSkill(home, '.trae-cn', 'geekgeekrun', '0.9.0')
    writeSkill(home, '.trae-cn', 'geekgeekrun-launch', '0.9.0')
    fs.writeFileSync(
      path.join(home, '.trae-cn', 'skill-config.json'),
      '\uFEFF' + JSON.stringify({ managedSkills: { other: 'user_upload' }, keep: 1 }),
      'utf8'
    )

    const results = await installSkills(['trae-cn'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ action: 'upgrade', status: 'success' })

    const config = JSON.parse(
      fs.readFileSync(path.join(home, '.trae-cn', 'skill-config.json'), 'utf8')
    )
    expect(config.keep).toBe(1)
    expect(config.managedSkills).toMatchObject({
      other: 'user_upload',
      geekgeekrun: 'user_upload',
      'geekgeekrun-launch': 'user_upload'
    })
  })

  it('未识别 → 按安装处理并写入内置版本（确认由渲染层负责）', async () => {
    const home = makeHome()
    writeSkillWithoutVersion(home, '.claude', 'geekgeekrun')
    const results = await installSkills(['claude'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ action: 'install', status: 'success' })
    expect(readInstalled(home, '.claude', 'geekgeekrun')).toBe(BUNDLED_SKILL_VERSION)
  })

  it('已安装 + force → 重装并返回 upgrade', async () => {
    const home = makeHome()
    writeSkill(home, '.openclaw', 'geekgeekrun', BUNDLED_SKILL_VERSION)
    writeSkill(home, '.openclaw', 'geekgeekrun-launch', BUNDLED_SKILL_VERSION)
    const results = await installSkills(['openclaw'], {
      home,
      delayMs: 0,
      forceToolIds: ['openclaw']
    })
    expect(results[0]).toMatchObject({ action: 'upgrade', status: 'success' })
  })

  it('已是最新 → noop，不覆盖文件', async () => {
    const home = makeHome()
    writeSkill(home, '.openclaw', 'geekgeekrun', BUNDLED_SKILL_VERSION)
    writeSkill(home, '.openclaw', 'geekgeekrun-launch', BUNDLED_SKILL_VERSION)
    const before = fs.readFileSync(
      path.join(home, '.openclaw', 'skills', 'geekgeekrun', 'SKILL.md'),
      'utf8'
    )
    const results = await installSkills(['openclaw'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ action: 'noop', status: 'success' })
    expect(
      fs.readFileSync(path.join(home, '.openclaw', 'skills', 'geekgeekrun', 'SKILL.md'), 'utf8')
    ).toBe(before)
  })

  it('本地版本更高默认 noop，只有 allowDowngradeIds 才覆盖', async () => {
    const home = makeHome()
    writeSkill(home, '.qoder', 'geekgeekrun', '2.0.0')
    writeSkill(home, '.qoder', 'geekgeekrun-launch', '2.0.0')
    const before = fs.readFileSync(
      path.join(home, '.qoder', 'skills', 'geekgeekrun', 'SKILL.md'),
      'utf8'
    )

    const skipped = await installSkills(['qoder'], { home, delayMs: 0 })
    expect(skipped[0]).toMatchObject({ action: 'noop', status: 'success' })
    expect(
      fs.readFileSync(path.join(home, '.qoder', 'skills', 'geekgeekrun', 'SKILL.md'), 'utf8')
    ).toBe(before)

    const forced = await installSkills(['qoder'], {
      home,
      delayMs: 0,
      allowDowngradeIds: ['qoder']
    })
    expect(forced[0]).toMatchObject({ action: 'upgrade', status: 'success' })
    expect(readInstalled(home, '.qoder', 'geekgeekrun')).toBe(BUNDLED_SKILL_VERSION)
  })

  it('单个工具失败不影响其它工具', async () => {
    const home = makeHome()
    writeSkill(home, '.trae', 'geekgeekrun', '0.9.0')
    writeSkill(home, '.trae', 'geekgeekrun-launch', '0.9.0')
    fs.writeFileSync(path.join(home, '.trae', 'skill-config.json'), '{ 半截', 'utf8')

    const results = await installSkills(['trae', 'qoder'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ toolId: 'trae', status: 'failed' })
    expect(results[0].error).toContain('skill-config.json')
    expect(results[1]).toMatchObject({ toolId: 'qoder', status: 'success' })
    // 损坏的配置不会被覆盖
    expect(fs.readFileSync(path.join(home, '.trae', 'skill-config.json'), 'utf8')).toBe('{ 半截')
  })

  it('ChatGPT 成功时附带桌面版启用提示', async () => {
    const home = makeHome()
    const results = await installSkills(['chatgpt'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ toolId: 'chatgpt', status: 'success' })
    expect(results[0].note).toContain('Plugins')
  })

  it('停止在工具之间生效：当前完成后不再开始下一个', async () => {
    const home = makeHome()
    const results = await installSkills(['qoder', 'openclaw', 'claude'], {
      home,
      delayMs: 0,
      onProgress: (progress) => {
        if (progress.phase === 'done' && progress.index === 1) {
          requestSkillInstallCancel()
        }
      }
    })
    expect(results.map((item) => item.toolId)).toEqual(['qoder'])
    expect(readInstalled(home, '.openclaw', 'geekgeekrun')).toBeNull()
  })
})

describe('deleteSkills', () => {
  it('删除两个 Skill 与 Trae 条目，保留其它条目', async () => {
    const home = makeHome()
    writeSkill(home, '.trae-cn', 'geekgeekrun', BUNDLED_SKILL_VERSION)
    writeSkill(home, '.trae-cn', 'geekgeekrun-launch', BUNDLED_SKILL_VERSION)
    fs.writeFileSync(
      path.join(home, '.trae-cn', 'skill-config.json'),
      JSON.stringify({
        managedSkills: {
          other: 'user_upload',
          geekgeekrun: 'user_upload',
          'geekgeekrun-launch': 'user_upload'
        },
        keep: 1
      }),
      'utf8'
    )

    const results = await deleteSkills(['trae-cn'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ toolId: 'trae-cn', status: 'success' })
    expect(fs.existsSync(path.join(home, '.trae-cn', 'skills', 'geekgeekrun'))).toBe(false)
    expect(fs.existsSync(path.join(home, '.trae-cn', 'skills', 'geekgeekrun-launch'))).toBe(false)

    const config = JSON.parse(
      fs.readFileSync(path.join(home, '.trae-cn', 'skill-config.json'), 'utf8')
    )
    expect(config.keep).toBe(1)
    expect(config.managedSkills).toEqual({ other: 'user_upload' })
  })

  it('未识别也能删除', async () => {
    const home = makeHome()
    writeSkillWithoutVersion(home, '.claude', 'geekgeekrun')
    const results = await deleteSkills(['claude'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ status: 'success' })
    expect(fs.existsSync(path.join(home, '.claude', 'skills', 'geekgeekrun'))).toBe(false)
  })

  it('Trae 配置损坏 → 失败、目录保留、配置不被覆盖', async () => {
    const home = makeHome()
    writeSkill(home, '.trae', 'geekgeekrun', BUNDLED_SKILL_VERSION)
    writeSkill(home, '.trae', 'geekgeekrun-launch', BUNDLED_SKILL_VERSION)
    fs.writeFileSync(path.join(home, '.trae', 'skill-config.json'), '{ 半截', 'utf8')

    const results = await deleteSkills(['trae'], { home, delayMs: 0 })
    expect(results[0]).toMatchObject({ status: 'failed' })
    expect(results[0].error).toContain('skill-config.json')
    expect(fs.existsSync(path.join(home, '.trae', 'skills', 'geekgeekrun'))).toBe(true)
    expect(fs.readFileSync(path.join(home, '.trae', 'skill-config.json'), 'utf8')).toBe('{ 半截')
  })
})
