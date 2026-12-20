import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HttpException } from '@nestjs/common'
import { ConfigService } from '../config/config.service.js'
import { ResumesController } from './resumes.controller.js'

let runtimeDir = ''
let config: ConfigService
let controller: ResumesController
let broadcasts: unknown[]

function resumeFile(): string {
  return path.join(runtimeDir, 'config', 'resumes.json')
}

function readResumes(): any[] {
  return JSON.parse(fs.readFileSync(resumeFile(), 'utf8'))
}

function seed(entries: unknown[]): void {
  fs.mkdirSync(path.dirname(resumeFile()), { recursive: true })
  fs.writeFileSync(resumeFile(), JSON.stringify(entries), 'utf8')
}

function statusOf(fn: () => unknown): number | null {
  try {
    fn()
    return null
  } catch (err) {
    if (err instanceof HttpException) return err.getStatus()
    throw err
  }
}

const validContent = {
  name: '测试候选人',
  expectJob: '前端工程师',
  geekWorkExpList: [
    {
      company: '示例公司',
      positionName: '前端',
      startYearMon: '2021-01',
      endYearMon: '2023-01',
      performance: '',
      workDescription: '- 负责前端开发'
    }
  ]
}

beforeEach(() => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-resume-import-'))
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  config = new ConfigService()
  controller = new ResumesController(config)
  broadcasts = []
  controller.setBroadcast((msg) => broadcasts.push(msg))
})

afterEach(() => {
  delete process.env.GEEKGEEKRUN_HOME
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

describe('POST /api/resumes', () => {
  it('新简历追加启用，其余历史简历停用但保留', () => {
    const old = {
      id: 'rs_old',
      alias: '旧简历',
      name: '旧简历',
      content: { name: '旧' },
      enabled: true
    }
    seed([old])

    const result = controller.import({ resumes: [{ content: validContent }] })
    expect(result).toMatchObject({ count: 2, disabledExisting: 1 })
    expect(result.added).toHaveLength(1)
    expect(result.added[0]).toMatchObject({
      alias: '简历2',
      enabled: true,
      schemaVersion: 2,
      reused: false
    })
    expect(result.added[0]).not.toHaveProperty('content')
    expect(broadcasts).toEqual([
      expect.objectContaining({ type: 'config-updated', name: 'resumes.json' })
    ])

    const saved = readResumes()
    expect(saved[0]).toEqual({ ...old, enabled: false })
    expect(saved[1]).toMatchObject({
      alias: '简历2',
      name: '简历2',
      enabled: true,
      source: 'import',
      content: expect.objectContaining({ name: '测试候选人' })
    })
    expect(saved[1].id).toMatch(/^rs_/)
  })

  it('已有相同内容的简历：直接启用那条，不再追加', () => {
    seed([
      {
        id: 'rs_same',
        alias: '已有简历',
        name: '已有简历',
        content: validContent,
        enabled: false
      }
    ])

    const result = controller.import({ resumes: [{ content: validContent }] })
    expect(result).toMatchObject({ count: 1, disabledExisting: 0 })
    expect(result.added).toEqual([
      {
        id: 'rs_same',
        alias: '已有简历',
        enabled: true,
        schemaVersion: 1,
        reused: true
      }
    ])

    const saved = readResumes()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ id: 'rs_same', enabled: true })
  })

  it('一次上传多份：新内容追加，命中已有的直接启用，其它历史停用', () => {
    seed([
      { id: 'rs_a', alias: 'A', content: { name: 'A' }, enabled: true },
      { id: 'rs_b', alias: 'B', content: validContent, enabled: false }
    ])

    const result = controller.import({
      resumes: [
        { alias: '版本1', content: validContent },
        { alias: '版本2', content: { ...validContent, name: '另一个版本' } }
      ]
    })

    expect(result).toMatchObject({ count: 3, disabledExisting: 1 })
    expect(result.added.map((item: { reused: boolean }) => item.reused)).toEqual([true, false])
    expect(result.added[0].id).toBe('rs_b')
    expect(result.added[1]).toMatchObject({ alias: '版本2', reused: false })

    const saved = readResumes()
    expect(saved[0]).toMatchObject({ id: 'rs_a', enabled: false })
    expect(saved[1]).toMatchObject({ id: 'rs_b', enabled: true })
    expect(saved[2]).toMatchObject({ alias: '版本2', enabled: true })
  })

  it('同一批里重复上传同一份简历：只保留一条', () => {
    const result = controller.import({
      resumes: [{ content: validContent }, { content: validContent }]
    })
    expect(result.count).toBe(1)
    expect(result.added).toHaveLength(2)
    expect(result.added[0].id).toBe(result.added[1].id)
    expect(readResumes()).toHaveLength(1)
  })

  it('空数组/空简历/非法内容返回 400，且不写文件', () => {
    expect(statusOf(() => controller.import({ resumes: [] }))).toBe(400)
    expect(statusOf(() => controller.import({ resumes: [{ content: {} }] }))).toBe(400)
    expect(fs.existsSync(resumeFile())).toBe(false)
  })

  it('一次上传中任一简历非法 → 整批拒绝，不写文件', () => {
    seed([{ id: 'rs_old', alias: '旧', content: { name: '旧' }, enabled: true }])
    const before = fs.readFileSync(resumeFile(), 'utf8')

    expect(
      statusOf(() =>
        controller.import({
          resumes: [{ content: validContent }, { content: {} }]
        })
      )
    ).toBe(400)
    expect(fs.readFileSync(resumeFile(), 'utf8')).toBe(before)
  })

  it('别名过长返回 400', () => {
    expect(
      statusOf(() =>
        controller.import({ resumes: [{ alias: 'a'.repeat(31), content: validContent }] })
      )
    ).toBe(400)
  })

  it('超过 20 条返回 409', () => {
    seed(Array.from({ length: 19 }, (_, i) => ({ id: `rs_${i}`, content: { name: `r${i}` } })))
    expect(
      statusOf(() =>
        controller.import({
          resumes: [{ content: validContent }, { content: { ...validContent, name: '另一个' } }]
        })
      )
    ).toBe(409)
  })

  it('简历文件损坏返回 409 且保留原文件', () => {
    fs.mkdirSync(path.dirname(resumeFile()), { recursive: true })
    fs.writeFileSync(resumeFile(), '{ 半截', 'utf8')

    expect(statusOf(() => controller.import({ resumes: [{ content: validContent }] }))).toBe(409)
    expect(fs.readFileSync(resumeFile(), 'utf8')).toBe('{ 半截')
  })
})
