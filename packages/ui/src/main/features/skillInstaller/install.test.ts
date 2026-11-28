import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BUNDLED_SKILL_VERSION } from './bundled-skills'
import { installSkills, requestSkillInstallCancel } from './install'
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
    `---\nname: ${name}\nversion: ${version}\n---\n\n# old\n`,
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
