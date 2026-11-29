import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 简历库文件读写。
 *
 * 关键回归：损坏的 `resumes.json` MUST 保留在磁盘上（`readConfigFile()` 会删除，
 * 简历一旦损坏就等于丢数据）。写入经 config-store，这里用 mock 断言归一化结果。
 */

const writeConfig = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../config-store', () => ({ writeConfig }))

import {
  readResumeFileSafe,
  writeResumeEntries,
  saveEntry,
  renameResume,
  setResumeEnabled,
  readEnabledResumes,
  ResumeFileCorruptError
} from './library'
import { normalizeResumeFile, type ResumeEntry } from '../../../common/utils/resume'

const makeContent = (overrides = {}) => ({
  name: '张三',
  workYearDesc: '5 年',
  expectJob: '前端工程师',
  userDescription: '熟悉 Vue',
  geekWorkExpList: [
    {
      company: 'ACME',
      positionName: '前端',
      startYearMon: '2020-01',
      endYearMon: '2023-01',
      performance: '',
      workDescription: '开发'
    }
  ],
  geekProjExpList: [
    {
      name: '监控平台',
      startYearMon: '2021-01',
      endYearMon: '2022-01',
      roleName: '负责人',
      projectDescription: '搭建监控',
      performance: ''
    }
  ],
  expectSalary: ['20K', '30K'],
  ...overrides
})

function entriesFixture(): ResumeEntry[] {
  return normalizeResumeFile([
    { id: 'a', alias: 'A', content: makeContent() },
    { id: 'b', alias: 'B', content: makeContent() },
    { id: 'c', alias: 'C', content: makeContent() }
  ])
}

let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-resume-library-'))
  vi.clearAllMocks()
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('readResumeFileSafe', () => {
  it('文件不存在返回空数组', () => {
    expect(readResumeFileSafe(path.join(dir, 'missing.json'))).toEqual([])
  })

  it('历史单条格式读成一条简历，并忽略旧的默认字段', () => {
    const filePath = path.join(dir, 'resumes.json')
    fs.writeFileSync(
      filePath,
      JSON.stringify([{ name: '旧简历', updateTime: 1, content: makeContent() }])
    )
    const entries = readResumeFileSafe(filePath)
    expect(entries).toHaveLength(1)
    expect(entries[0]).not.toHaveProperty('isDefault')
    expect(entries[0].alias).toBe('旧简历')
  })

  it('损坏 JSON 抛错且原文件不被删除或改写', () => {
    const filePath = path.join(dir, 'resumes.json')
    fs.writeFileSync(filePath, '{oops')
    expect(() => readResumeFileSafe(filePath)).toThrow(ResumeFileCorruptError)
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('{oops')
    expect(fs.existsSync(filePath)).toBe(true)
  })

  it('合法 JSON 但不是数组同样按损坏处理并保留文件', () => {
    const filePath = path.join(dir, 'resumes.json')
    fs.writeFileSync(filePath, JSON.stringify({ resumes: [] }))
    expect(() => readResumeFileSafe(filePath)).toThrow(ResumeFileCorruptError)
    expect(fs.existsSync(filePath)).toBe(true)
  })
})

describe('writeResumeEntries', () => {
  it('归一化后写回全部条目，name 与 alias 镜像', async () => {
    const input = entriesFixture()
    const result = await writeResumeEntries(input)
    expect(result).toHaveLength(3)
    expect(result.every((entry) => !Object.hasOwn(entry, 'isDefault'))).toBe(true)
    expect(result.every((entry) => entry.name === entry.alias)).toBe(true)
    expect(writeConfig).toHaveBeenCalledWith('resumes.json', result)
  })

  it('超过条目上限时拒绝且不写入', async () => {
    const base = entriesFixture()
    const tooMany = Array.from({ length: 21 }, (_, index) => ({
      ...base[0],
      id: `r${index}`
    }))
    await expect(writeResumeEntries(tooMany)).rejects.toThrow('TOO_MANY_RESUMES')
    expect(writeConfig).not.toHaveBeenCalled()
  })
})

describe('renameResume', () => {
  it('立即改别名与 name 镜像，内容不动、其他条目不受影响', async () => {
    const filePath = path.join(dir, 'resumes.json')
    const current = entriesFixture()
    fs.writeFileSync(filePath, JSON.stringify(current))

    const result = await renameResume('a', '  新别名  ', filePath)

    expect(result.find((entry) => entry.id === 'a')?.alias).toBe('新别名')
    expect(result.find((entry) => entry.id === 'a')?.name).toBe('新别名')
    expect(result.find((entry) => entry.id === 'a')?.content).toEqual(current[0].content)
    expect(result.find((entry) => entry.id === 'b')?.alias).toBe('B')
    expect(writeConfig).toHaveBeenCalledTimes(1)
  })

  it('空别名与不存在的 id 拒绝写盘', async () => {
    const filePath = path.join(dir, 'resumes.json')
    fs.writeFileSync(filePath, JSON.stringify(entriesFixture()))
    await expect(renameResume('a', '   ', filePath)).rejects.toThrow('EMPTY_ALIAS')
    await expect(renameResume('missing', '新名', filePath)).rejects.toThrow('RESUME_NOT_FOUND')
    expect(writeConfig).not.toHaveBeenCalled()
  })
})

describe('setResumeEnabled / readEnabledResumes', () => {
  it('立即写盘且只改目标条目', async () => {
    const filePath = path.join(dir, 'resumes.json')
    const current = entriesFixture()
    fs.writeFileSync(filePath, JSON.stringify(current))

    const result = await setResumeEnabled('b', false, filePath)

    expect(result.find((entry) => entry.id === 'a')?.enabled).toBe(true)
    expect(result.find((entry) => entry.id === 'b')?.enabled).toBe(false)
    expect(writeConfig).toHaveBeenCalledTimes(1)
  })

  it('读取时过滤关闭的简历', () => {
    const filePath = path.join(dir, 'resumes.json')
    const current = entriesFixture().map((entry) =>
      entry.id === 'b' ? { ...entry, enabled: false } : entry
    )
    fs.writeFileSync(filePath, JSON.stringify(current))
    expect(readEnabledResumes(filePath).map((entry) => entry.id)).toEqual(['a', 'c'])
  })

  it('不存在的 id 拒绝', async () => {
    const filePath = path.join(dir, 'resumes.json')
    fs.writeFileSync(filePath, JSON.stringify(entriesFixture()))
    await expect(setResumeEnabled('missing', false, filePath)).rejects.toThrow(
      'RESUME_NOT_FOUND'
    )
  })
})

describe('saveEntry', () => {
  it('按 id 替换目标条目，其他条目原样保留', async () => {
    const filePath = path.join(dir, 'resumes.json')
    const current = entriesFixture()
    fs.writeFileSync(filePath, JSON.stringify(current))

    const updated = {
      ...current[0],
      alias: '新别名',
      content: { ...current[0].content, expectJob: 'Node 工程师' }
    }
    const result = await saveEntry(updated, filePath)

    expect(result.find((entry) => entry.id === 'a')?.alias).toBe('新别名')
    expect(result.find((entry) => entry.id === 'a')?.content.expectJob).toBe('Node 工程师')
    expect(result.find((entry) => entry.id === 'b')?.content).toEqual(current[1].content)
    expect(result.find((entry) => entry.id === 'c')?.content).toEqual(current[2].content)
    expect(writeConfig).toHaveBeenCalledTimes(1)
  })

  it('找不到 id 时追加到末尾', async () => {
    const filePath = path.join(dir, 'resumes.json')
    const current = entriesFixture()
    fs.writeFileSync(filePath, JSON.stringify(current))
    const extra = { ...current[0], id: 'd', alias: 'D' }
    const result = await saveEntry(extra, filePath)
    expect(result.map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})
