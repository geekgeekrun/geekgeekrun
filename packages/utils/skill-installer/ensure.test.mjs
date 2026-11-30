import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BUNDLED_SKILL_VERSION } from './bundled.mjs'
import { ensureSkills, SKILL_RELEASE_PAGE_URL } from './ensure.mjs'
import { withManagedMarker } from './skill-content.mjs'
import { readSkillManaged, readSkillVersion } from './version.mjs'

let home = ''

function skillFile(toolDir, name = 'geekgeekrun') {
  return path.join(home, toolDir, 'skills', name, 'SKILL.md')
}

function writeSkill(toolDir, { version, managed = true, name = 'geekgeekrun' }) {
  const frontmatter = [
    '---',
    `name: ${name}`,
    `description: test ${name}`,
    'metadata:',
    `  version: "${version}"`,
    '---',
    '',
    `# ${name}`
  ].join('\n')
  const file = skillFile(toolDir, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, managed ? withManagedMarker(frontmatter) : frontmatter, 'utf8')
  return file
}

function statusOf(report, toolId) {
  return report.results.find((item) => item.toolId === toolId)
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skill-ensure-'))
})

afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true })
})

describe('ensureSkills', async () => {
  it('没有任何 Skill 时报 notInstalled，且不写文件', async () => {
    const report = await ensureSkills({ home, appVersion: '9.9.9' })
    expect(report.appVersion).toBe('9.9.9')
    expect(report.bundledVersion).toBe(BUNDLED_SKILL_VERSION)
    expect(report.releasePageUrl).toBe(SKILL_RELEASE_PAGE_URL)
    expect(report.results.every((item) => item.status === 'notInstalled')).toBe(true)
    expect(fs.existsSync(path.join(home, '.trae'))).toBe(false)
  })

  it('本程序管理且版本较低时自动升级，并写入安装标记', async () => {
    writeSkill('.trae', { version: '0.9.0' })
    writeSkill('.trae', { version: '0.9.0', name: 'geekgeekrun-launch' })

    const report = await ensureSkills({ home })
    const trae = statusOf(report, 'trae')
    expect(trae).toMatchObject({ status: 'updated', installedVersion: '0.9.0' })
    expect(trae.to).toBe(BUNDLED_SKILL_VERSION)

    const raw = fs.readFileSync(skillFile('.trae'), 'utf8')
    expect(readSkillVersion(raw)).toBe(BUNDLED_SKILL_VERSION)
    expect(readSkillManaged(raw)).toBe(true)
  })

  it('本地版本更高时报 appOutdated，保持文件不动', async () => {
    const file = writeSkill('.qoder', { version: '2.0.0', name: 'geekgeekrun' })
    writeSkill('.qoder', { version: '2.0.0', name: 'geekgeekrun-launch' })
    const before = fs.readFileSync(file, 'utf8')

    const report = await ensureSkills({ home })
    expect(statusOf(report, 'qoder')).toMatchObject({
      status: 'appOutdated',
      installedVersion: '2.0.0'
    })
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
  })

  it('只有显式传入 downgradeToolIds 才降级覆盖 appOutdated', async () => {
    const file = writeSkill('.qoder', { version: '2.0.0' })
    writeSkill('.qoder', { version: '2.0.0', name: 'geekgeekrun-launch' })

    const skipped = await ensureSkills({ home })
    expect(statusOf(skipped, 'qoder').status).toBe('appOutdated')
    expect(readSkillVersion(fs.readFileSync(file, 'utf8'))).toBe('2.0.0')

    const forced = await ensureSkills({ home, downgradeToolIds: ['qoder'] })
    expect(statusOf(forced, 'qoder')).toMatchObject({
      status: 'updated',
      installedVersion: '2.0.0',
      to: BUNDLED_SKILL_VERSION
    })
    expect(readSkillVersion(fs.readFileSync(file, 'utf8'))).toBe(BUNDLED_SKILL_VERSION)
  })

  it('未识别（无安装标记）时只报告 unmanaged，不覆盖', async () => {
    const file = writeSkill('.claude', { version: '0.9.0', managed: false })
    const before = fs.readFileSync(file, 'utf8')

    const report = await ensureSkills({ home })
    expect(statusOf(report, 'claude').status).toBe('unmanaged')
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
  })

  it('已是内置版本时报 upToDate，latestRelease 原样带回', async () => {
    writeSkill('.openclaw', { version: BUNDLED_SKILL_VERSION })
    writeSkill('.openclaw', { version: BUNDLED_SKILL_VERSION, name: 'geekgeekrun-launch' })

    const report = await ensureSkills({
      home,
      latestRelease: { version: '9.9.9', releasePageUrl: 'https://example.com/r' }
    })
    expect(statusOf(report, 'openclaw').status).toBe('upToDate')
    expect(report.latestRelease).toEqual({
      version: '9.9.9',
      releasePageUrl: 'https://example.com/r'
    })
  })
})
