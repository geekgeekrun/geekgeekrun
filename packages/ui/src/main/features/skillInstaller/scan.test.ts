import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scanSkills } from './scan'

let homes: string[] = []

function makeHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skill-scan-'))
  homes.push(home)
  return home
}

function writeSkill(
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

afterEach(() => {
  for (const home of homes) {
    fs.rmSync(home, { recursive: true, force: true })
  }
  homes = []
})

describe('scanSkills', () => {
  it('空主目录：十九种工具都未安装、Skill 未安装', () => {
    const result = scanSkills({ home: makeHome() })
    expect(result.tools).toHaveLength(19)
    expect(result.tools.map((tool) => tool.id)).toEqual([
      'trae',
      'trae-cn',
      'qoder',
      'qoder-cn',
      'openclaw',
      'claude',
      'chatgpt',
      'workbuddy',
      'codebuddy',
      'deepseek-harness',
      'kimi',
      'kimi-code',
      'qwenwork',
      'glm',
      'minimax',
      'doubao',
      'namiwork',
      'autoclaw',
      'cursor'
    ])
    for (const tool of result.tools) {
      expect(tool.status).toBe('not-installed')
      expect(tool.toolInstalled).toBe(false)
      expect(tool.skillDirExists).toBe(false)
      expect(tool.installedVersion).toBeNull()
    }
  })

  it('两个 Skill 都是当前版本 → installed', () => {
    const home = makeHome()
    writeSkill(home, '.trae-cn', 'geekgeekrun', '1.0.0')
    writeSkill(home, '.trae-cn', 'geekgeekrun-launch', '1.0.0')
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'trae-cn')!
    expect(tool.toolInstalled).toBe(true)
    expect(tool.status).toBe('installed')
    expect(tool.installedVersion).toBe('1.0.0')
  })

  it('任一 Skill 版本落后 → outdated，并取较低版本', () => {
    const home = makeHome()
    writeSkill(home, '.qoder-cn', 'geekgeekrun', '0.9.0')
    writeSkill(home, '.qoder-cn', 'geekgeekrun-launch', '1.0.0')
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'qoder-cn')!
    expect(tool.status).toBe('outdated')
    expect(tool.installedVersion).toBe('0.9.0')
  })

  it('缺一个 Skill → outdated', () => {
    const home = makeHome()
    writeSkill(home, '.openclaw', 'geekgeekrun', '1.0.0')
    const missing = scanSkills({ home }).tools.find((item) => item.id === 'openclaw')!
    expect(missing.status).toBe('outdated')
    expect(missing.installedVersion).toBe('1.0.0')
  })

  it('任一 Skill 版本高于内置 → appOutdated', () => {
    const home = makeHome()
    writeSkill(home, '.qoder', 'geekgeekrun', '2.0.0')
    writeSkill(home, '.qoder', 'geekgeekrun-launch', '1.0.0')
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'qoder')!
    expect(tool.status).toBe('appOutdated')
    expect(tool.installedVersion).toBe('1.0.0')
  })

  it('存在同名 Skill 但版本不可解析 → unknown', () => {
    const home = makeHome()
    writeSkill(home, '.openclaw', 'geekgeekrun', null)
    const invalid = scanSkills({ home }).tools.find((item) => item.id === 'openclaw')!
    expect(invalid.status).toBe('unknown')
    expect(invalid.installedVersion).toBeNull()
  })

  it('同名 Skill 有版本但不是本程序写入 → unknown', () => {
    const home = makeHome()
    writeSkill(home, '.claude', 'geekgeekrun', '2.0.0', false)
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'claude')!
    expect(tool.status).toBe('unknown')
    expect(tool.skills[0]).toMatchObject({ managed: false, version: '2.0.0' })
  })

  it('工具数据目录存在但没有 Skill → toolInstalled 且 not-installed', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'claude')!
    expect(tool.toolInstalled).toBe(true)
    expect(tool.skillDirExists).toBe(false)
    expect(tool.status).toBe('not-installed')
  })

  it('Skill 目录存在但没有 SKILL.md → not-installed，但标记目录存在', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.qoder', 'skills'), { recursive: true })
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'qoder')!
    expect(tool.status).toBe('not-installed')
    expect(tool.skillDirExists).toBe(true)
  })

  it('ChatGPT 使用 ~/.agents', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.agents'), { recursive: true })
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'chatgpt')!
    expect(tool.toolInstalled).toBe(true)
    expect(tool.skillDir).toBe(path.join(home, '.agents', 'skills'))
  })

  it('WorkBuddy / CodeBuddy 使用各自独立的 .workbuddy / .codebuddy', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.workbuddy'), { recursive: true })
    fs.mkdirSync(path.join(home, '.codebuddy'), { recursive: true })
    const tools = scanSkills({ home }).tools
    const workbuddy = tools.find((item) => item.id === 'workbuddy')!
    const codebuddy = tools.find((item) => item.id === 'codebuddy')!
    expect(workbuddy.skillDir).toBe(path.join(home, '.workbuddy', 'skills'))
    expect(codebuddy.skillDir).toBe(path.join(home, '.codebuddy', 'skills'))
  })

  it('DeepSeek / 千问办公 / GLM / MiniMax 使用各自独立目录', () => {
    const home = makeHome()
    const expected = {
      'deepseek-harness': '.dsh',
      qwenwork: '.qwenworkcn',
      glm: '.zcode',
      minimax: '.minimax'
    }
    for (const [id, dir] of Object.entries(expected)) {
      fs.mkdirSync(path.join(home, dir), { recursive: true })
      const tool = scanSkills({ home }).tools.find((item) => item.id === id)!
      expect(tool.skillDir).toBe(path.join(home, dir, 'skills'))
    }
  })

  it('Kimi 桌面版使用 kimi-desktop/daimon-share/daimon/skills', () => {
    const home = makeHome()
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'kimi')!
    expect(tool.skillDir).toBe(
      path.join(home, 'AppData', 'Roaming', 'kimi-desktop', 'daimon-share', 'daimon', 'skills')
    )
  })

  it('Kimi Code 使用 ~/.kimi-code/skills，并支持 KIMI_CODE_HOME', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.kimi-code'), { recursive: true })
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'kimi-code')!
    expect(tool.skillDir).toBe(path.join(home, '.kimi-code', 'skills'))

    const override = path.join(home, 'custom-kimi-code')
    const prev = process.env.KIMI_CODE_HOME
    process.env.KIMI_CODE_HOME = override
    try {
      const overridden = scanSkills({ home }).tools.find((item) => item.id === 'kimi-code')!
      expect(overridden.skillDir).toBe(path.join(override, 'skills'))
    } finally {
      if (prev === undefined) delete process.env.KIMI_CODE_HOME
      else process.env.KIMI_CODE_HOME = prev
    }
  })

  it('NamiWork 使用 engine/.claude/skills，AutoClaw 使用 ~/.openclaw-autoclaw/skills', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.namiwork'), { recursive: true })
    fs.mkdirSync(path.join(home, '.openclaw-autoclaw'), { recursive: true })
    const tools = scanSkills({ home }).tools
    const namiwork = tools.find((item) => item.id === 'namiwork')!
    const autoclaw = tools.find((item) => item.id === 'autoclaw')!
    expect(namiwork.skillDir).toBe(
      path.join(home, '.namiwork', 'engine', '.claude', 'skills')
    )
    expect(autoclaw.skillDir).toBe(
      path.join(home, '.openclaw-autoclaw', 'skills')
    )
  })

  it('Cursor 使用 ~/.cursor/skills', () => {
    const home = makeHome()
    fs.mkdirSync(path.join(home, '.cursor'), { recursive: true })
    const tool = scanSkills({ home }).tools.find((item) => item.id === 'cursor')!
    expect(tool.skillDir).toBe(path.join(home, '.cursor', 'skills'))
  })

  it('豆包工作支持 DOUBAO_SKILLS_DIR 覆盖', () => {
    const home = makeHome()
    const dir = path.join(home, 'doubao-skills')
    const prev = process.env.DOUBAO_SKILLS_DIR
    process.env.DOUBAO_SKILLS_DIR = dir
    try {
      const tool = scanSkills({ home }).tools.find((item) => item.id === 'doubao')!
      expect(tool.skillDir).toBe(dir)
    } finally {
      if (prev === undefined) delete process.env.DOUBAO_SKILLS_DIR
      else process.env.DOUBAO_SKILLS_DIR = prev
    }
  })
})
