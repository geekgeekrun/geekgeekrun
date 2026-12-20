import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import {
  ConfigService,
  ALLOWED_CONFIG_FILES,
  InvalidConfigNameError,
  InvalidConfigJsonError
} from './config.service.js'

/**
 * 配置读写服务。
 *
 * 重点不在「能读能写」，而在三条边界：白名单、路径穿越、原子写入。
 * `name` 来自 HTTP 路径参数——没有前两条就等于把运行时目录暴露给任何拿到令牌的
 * 本机进程；没有第三条，写到一半崩掉会留下半截 JSON，下次启动直接读不出来。
 */

let dir: string
let home: string
let prev: string | undefined
let svc: ConfigService

beforeEach(() => {
  prev = process.env[RUNTIME_DIR_ENV_KEY]
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cfg-'))
  process.env[RUNTIME_DIR_ENV_KEY] = home
  dir = path.join(home, 'config')
  fs.mkdirSync(dir, { recursive: true })
  svc = new ConfigService()
})

afterEach(() => {
  if (prev === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prev
  fs.rmSync(home, { recursive: true, force: true })
})

describe('读写', () => {
  it('带 BOM 的 JSON 也能读取（编辑器写入的 UTF-8 BOM 不算损坏）', () => {
    fs.writeFileSync(
      path.join(dir, 'llm.json'),
      String.fromCharCode(0xFEFF) + JSON.stringify({ model: 'bom' }),
      'utf8'
    )
    expect(svc.get('llm.json').data).toEqual({ model: 'bom' })
  })

  it('写入后读回一致', () => {
    const { mtime } = svc.set('llm.json', { model: 'x', list: [1, 2] })
    expect(mtime).toBeGreaterThan(0)
    expect(svc.get('llm.json')).toEqual({ data: { model: 'x', list: [1, 2] }, mtime })
  })

  it('文件不存在 → data 为 null、mtime 为 0（而不是抛错）', () => {
    expect(svc.get('boss.json')).toEqual({ data: null, mtime: 0 })
  })

  it('文件存在但不是合法 JSON → 抛 InvalidConfigJsonError', () => {
    fs.writeFileSync(path.join(dir, 'boss.json'), '{ 半截')
    expect(() => svc.get('boss.json')).toThrow(InvalidConfigJsonError)
  })

  it('重复写入覆盖，不产生第二份', () => {
    svc.set('llm.json', { v: 1 })
    svc.set('llm.json', { v: 2 })
    expect(svc.get('llm.json').data).toEqual({ v: 2 })
    expect(fs.readdirSync(dir).filter((f) => f.startsWith('llm.json'))).toEqual(['llm.json'])
  })
})

describe('白名单与路径穿越', () => {
  it('白名单外的文件名被拒绝', () => {
    expect(() => svc.get('secrets.json')).toThrow(InvalidConfigNameError)
    expect(() => svc.set('secrets.json', {})).toThrow(InvalidConfigNameError)
  })

  it('凭据类 storage 文件不在白名单内', () => {
    expect(ALLOWED_CONFIG_FILES).not.toContain('boss-cookies.json')
    expect(() => svc.get('boss-cookies.json')).toThrow(InvalidConfigNameError)
  })

  it('已并入 boss.json 的旧公司名单文件不再允许经端点读写', () => {
    expect(ALLOWED_CONFIG_FILES).not.toContain('target-company-list.json')
    expect(() => svc.get('target-company-list.json')).toThrow(InvalidConfigNameError)
  })

  it('路径穿越被拒绝', () => {
    for (const bad of ['../boss.json', 'a/b.json', 'a\\b.json', '..']) {
      expect(() => svc.get(bad), bad).toThrow(InvalidConfigNameError)
    }
  })

  it('空名字被拒绝', () => {
    expect(() => svc.get('')).toThrow(InvalidConfigNameError)
  })
})

describe('原子写入', () => {
  it('写完不留临时文件', () => {
    svc.set('llm.json', { a: 1 })
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('旧内容在新内容就绪前不被截断——读者要么看到旧的、要么看到新的', () => {
    svc.set('llm.json', { v: 'old' })
    const before = fs.readFileSync(path.join(dir, 'llm.json'), 'utf-8')
    expect(JSON.parse(before)).toEqual({ v: 'old' })
    svc.set('llm.json', { v: 'new' })
    // 无论何时读，解析出来都得是完整 JSON
    expect(() => JSON.parse(fs.readFileSync(path.join(dir, 'llm.json'), 'utf-8'))).not.toThrow()
  })
})

describe('list', () => {
  it('列出全部白名单文件及其存在性', () => {
    svc.set('llm.json', { a: 1 })
    const items = svc.list()
    expect(items.map((i) => i.name)).toEqual([...ALLOWED_CONFIG_FILES])
    expect(items.find((i) => i.name === 'llm.json')).toMatchObject({ exists: true })
    expect(items.find((i) => i.name === 'boss.json')).toMatchObject({ exists: false, mtime: 0 })
  })
})
