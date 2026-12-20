import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from '@geekgeekrun/utils/skill-installer/bundled.mjs'
import { withManagedMarker } from '@geekgeekrun/utils/skill-installer/skill-content.mjs'
import { readSkillManaged, readSkillVersion } from '@geekgeekrun/utils/skill-installer/version.mjs'
import { AppModule } from '../app.module.js'
import { DaemonContext } from '../runtime/daemon-context.js'
import { getDataSource, resetDataSourceForTest } from '../data/data-source.js'

const TOKEN = 'skills-token'
const APP_VERSION = '1.2.3-e2e'
let app: NestExpressApplication | null = null
let port = 0
let runtimeDir = ''
let skillHome = ''

async function post(pathname: string, token?: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  let json: any = null
  try {
    json = await res.json()
  } catch {
    // 空响应体
  }
  return { status: res.status, json }
}

function seed(toolDir: string, version: string, managed = true) {
  for (const skill of BUNDLED_SKILLS) {
    const file = path.join(skillHome, toolDir, 'skills', skill.name, 'SKILL.md')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const frontmatter = [
      '---',
      `name: ${skill.name}`,
      `description: e2e ${skill.name}`,
      'metadata:',
      `  version: "${version}"`,
      '---',
      '',
      `# ${skill.name}`
    ].join('\n')
    fs.writeFileSync(file, managed ? withManagedMarker(frontmatter) : frontmatter, 'utf8')
  }
}

beforeAll(async () => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skills-runtime-'))
  skillHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skills-home-'))
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  process.env.GEEKGEEKRUN_SKILL_HOME = skillHome
  resetDataSourceForTest()
  const ctx = new DaemonContext({ token: TOKEN, version: APP_VERSION })
  app = await NestFactory.create<NestExpressApplication>(AppModule.register(ctx), { logger: false })
  await app.listen(0, '127.0.0.1')
  port = Number((await app.getUrl()).split(':').pop())
})

afterAll(async () => {
  const httpClose = app?.close()
  app = null
  const ds = await getDataSource().catch(() => null)
  await ds?.destroy().catch(() => {})
  resetDataSourceForTest()
  await httpClose
  delete process.env.GEEKGEEKRUN_SKILL_HOME
  fs.rmSync(runtimeDir, { recursive: true, force: true })
  fs.rmSync(skillHome, { recursive: true, force: true })
})

describe('POST /api/skills/ensure', () => {
  it('无令牌 401', async () => {
    const res = await post('/api/skills/ensure')
    expect(res.status).toBe(401)
  })

  it('旧版本自动升级，本地更高只报告，未识别不覆盖', async () => {
    seed('.trae', '0.9.0')
    seed('.qoder', '2.0.0')
    seed('.claude', '0.9.0', false)

    const res = await post('/api/skills/ensure', TOKEN)
    expect(res.status).toBe(201)
    expect(res.json.appVersion).toBe(APP_VERSION)
    expect(res.json.bundledVersion).toBe(BUNDLED_SKILL_VERSION)

    const byId = Object.fromEntries(
      res.json.results.map((item: any) => [item.toolId, item])
    )
    expect(byId.trae).toMatchObject({ status: 'updated', installedVersion: '0.9.0' })
    expect(byId.qoder).toMatchObject({ status: 'appOutdated', installedVersion: '2.0.0' })
    expect(byId.claude).toMatchObject({ status: 'unmanaged', installedVersion: '0.9.0' })
    expect(byId.openclaw).toMatchObject({ status: 'notInstalled' })

    const upgraded = fs.readFileSync(
      path.join(skillHome, '.trae', 'skills', 'geekgeekrun', 'SKILL.md'),
      'utf8'
    )
    expect(readSkillVersion(upgraded)).toBe(BUNDLED_SKILL_VERSION)
    expect(readSkillManaged(upgraded)).toBe(true)

    const untouched = fs.readFileSync(
      path.join(skillHome, '.qoder', 'skills', 'geekgeekrun', 'SKILL.md'),
      'utf8'
    )
    expect(readSkillVersion(untouched)).toBe('2.0.0')
  })

  it('再调一次为幂等：已是最新即 upToDate', async () => {
    const res = await post('/api/skills/ensure', TOKEN)
    const byId = Object.fromEntries(
      res.json.results.map((item: any) => [item.toolId, item])
    )
    expect(byId.trae).toMatchObject({
      status: 'upToDate',
      installedVersion: BUNDLED_SKILL_VERSION
    })
    expect(byId.qoder.status).toBe('appOutdated')
    expect(byId.claude.status).toBe('unmanaged')
  })

  it('只有显式传 downgradeToolIds 才降级覆盖本地更高版本', async () => {
    const res = await post('/api/skills/ensure', TOKEN, { downgradeToolIds: ['qoder'] })
    expect(res.status).toBe(201)
    const byId = Object.fromEntries(
      res.json.results.map((item: any) => [item.toolId, item])
    )
    expect(byId.qoder).toMatchObject({
      status: 'updated',
      installedVersion: '2.0.0',
      to: BUNDLED_SKILL_VERSION
    })
    const downgraded = fs.readFileSync(
      path.join(skillHome, '.qoder', 'skills', 'geekgeekrun', 'SKILL.md'),
      'utf8'
    )
    expect(readSkillVersion(downgraded)).toBe(BUNDLED_SKILL_VERSION)
  })
})
