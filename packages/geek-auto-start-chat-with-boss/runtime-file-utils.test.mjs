import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * runtime-file-utils.mjs 有【模块加载期副作用】：
 *   - import 即 ensureRuntimeFolderPathExist() 并可能触发一次性迁移，写 os.homedir()/.geekgeekrun。
 *   - runtimeFolderPath 在模块顶层由 os.homedir() 计算一次。
 * 因此每个用例：新建独立临时 HOME → 预建 .geekgeekrun/config 与 storage
 *   （模块级迁移会在 config 目录“存在”的前提下写文件，空目录 import 会 ENOENT）→
 *   改写 USERPROFILE/HOME → vi.resetModules() → 动态 import 拿到该 HOME 下的全新模块实例。
 */

const SRC_DIR = fileURLToPath(new URL('.', import.meta.url))
const ORIG_ENV = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME }

const readTemplate = (relFile) =>
  JSON.parse(fs.readFileSync(path.join(SRC_DIR, relFile), 'utf8'))

let ctx = null

function freshHome({ config = {}, storage = {} } = {}) {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-rfu-'))
  const configDir = path.join(homeDir, '.geekgeekrun', 'config')
  const storageDir = path.join(homeDir, '.geekgeekrun', 'storage')
  fs.mkdirSync(configDir, { recursive: true })
  fs.mkdirSync(storageDir, { recursive: true })
  for (const [name, content] of Object.entries(config)) {
    fs.writeFileSync(
      path.join(configDir, name),
      typeof content === 'string' ? content : JSON.stringify(content)
    )
  }
  for (const [name, content] of Object.entries(storage)) {
    fs.writeFileSync(
      path.join(storageDir, name),
      typeof content === 'string' ? content : JSON.stringify(content)
    )
  }
  process.env.USERPROFILE = homeDir
  process.env.HOME = homeDir
  ctx = { homeDir, configDir, storageDir }
  return ctx
}

async function loadModule(opts) {
  freshHome(opts)
  vi.resetModules()
  return import('./runtime-file-utils.mjs')
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

afterEach(() => {
  process.env.USERPROFILE = ORIG_ENV.USERPROFILE
  process.env.HOME = ORIG_ENV.HOME
  ctx = null
  vi.restoreAllMocks()
})

describe('configFileNameList', () => {
  it('导出既定的配置文件名清单', async () => {
    const m = await loadModule()
    expect(m.configFileNameList).toEqual([
      'boss.json',
      'dingtalk.json',
      'target-company-list.json',
      'llm.json',
      'common-job-condition-config.json'
    ])
  })
})

describe('首次初始化', () => {
  it('无 boss.json 时模块加载即用模板写出 common-job-condition-config.json', async () => {
    await loadModule()
    const written = readJson(path.join(ctx.configDir, 'common-job-condition-config.json'))
    expect(written).toEqual(readTemplate('default-config-file/common-job-condition-config.json'))
  })

  it('ensureConfigFileExist 用模板补齐所有缺失的配置文件', async () => {
    const m = await loadModule()
    // 除模块级已写出的 common-job-condition-config.json 外，其余尚缺
    for (const name of ['boss.json', 'dingtalk.json', 'target-company-list.json', 'llm.json']) {
      expect(fs.existsSync(path.join(ctx.configDir, name))).toBe(false)
    }
    m.ensureConfigFileExist()
    for (const name of m.configFileNameList) {
      expect(fs.existsSync(path.join(ctx.configDir, name))).toBe(true)
      expect(() => readJson(path.join(ctx.configDir, name))).not.toThrow()
    }
    expect(readJson(path.join(ctx.configDir, 'boss.json'))).toEqual(
      readTemplate('default-config-file/boss.json')
    )
  })
})

describe('writeConfigFile', () => {
  it('isSync=true 同步写入 JSON 字符串', async () => {
    const m = await loadModule()
    m.writeConfigFile('boss.json', { a: 1, b: 'x' }, { isSync: true })
    expect(fs.readFileSync(path.join(ctx.configDir, 'boss.json'), 'utf8')).toBe(
      JSON.stringify({ a: 1, b: 'x' })
    )
  })

  it('默认异步写入并返回 Promise', async () => {
    const m = await loadModule()
    const ret = m.writeConfigFile('dingtalk.json', { hello: 'world' })
    expect(ret).toBeInstanceOf(Promise)
    await ret
    expect(readJson(path.join(ctx.configDir, 'dingtalk.json'))).toEqual({ hello: 'world' })
  })
})

describe('readConfigFile', () => {
  it('返回已存在文件的解析对象', async () => {
    // 预置 common-job-condition-config.json 以跳过模块级迁移（否则会改写 boss.json）
    const m = await loadModule({
      config: { 'boss.json': { foo: 42 }, 'common-job-condition-config.json': {} }
    })
    expect(m.readConfigFile('boss.json')).toEqual({ foo: 42 })
  })

  it('已登记文件缺失时用模板重建并返回默认内容', async () => {
    const m = await loadModule()
    fs.rmSync(path.join(ctx.configDir, 'common-job-condition-config.json'), { force: true })
    // 确保 boss.json 也不存在
    expect(fs.existsSync(path.join(ctx.configDir, 'boss.json'))).toBe(false)
    const result = m.readConfigFile('boss.json')
    expect(result).toEqual(readTemplate('default-config-file/boss.json'))
    expect(fs.existsSync(path.join(ctx.configDir, 'boss.json'))).toBe(true)
  })

  it('已登记文件损坏时删除并用模板重建，返回默认内容', async () => {
    const m = await loadModule({ config: { 'boss.json': '{ this is not valid json' } })
    const result = m.readConfigFile('boss.json')
    expect(result).toEqual(readTemplate('default-config-file/boss.json'))
    // 重建后内容为合法 JSON
    expect(() => readJson(path.join(ctx.configDir, 'boss.json'))).not.toThrow()
  })

  it('未登记文件（不在模板表中）返回 null', async () => {
    const m = await loadModule()
    expect(m.readConfigFile('not-registered.json')).toBeNull()
  })
})

describe('storage 文件', () => {
  it('ensureStorageFileExist 用模板补齐所有存储文件', async () => {
    const m = await loadModule()
    m.ensureStorageFileExist()
    for (const name of m.storageFileNameList) {
      expect(fs.existsSync(path.join(ctx.storageDir, name))).toBe(true)
    }
    expect(readJson(path.join(ctx.storageDir, 'job-not-suit-reason-code-to-text-cache.json'))).toEqual(
      readTemplate('default-storage-file/job-not-suit-reason-code-to-text-cache.json')
    )
  })

  it('readStorageFile 文件缺失时用模板重建并返回默认内容', async () => {
    const m = await loadModule()
    // 模块加载不写 storage 文件，此处应触发 ensureStorageFileExist 重建
    expect(fs.existsSync(path.join(ctx.storageDir, 'boss-cookies.json'))).toBe(false)
    expect(m.readStorageFile('boss-cookies.json')).toEqual(
      readTemplate('default-storage-file/boss-cookies.json')
    )
    expect(fs.existsSync(path.join(ctx.storageDir, 'boss-cookies.json'))).toBe(true)
  })

  it('readStorageFile 默认按 JSON 解析', async () => {
    const m = await loadModule({ storage: { 'boss-cookies.json': [{ name: 'a' }] } })
    expect(m.readStorageFile('boss-cookies.json')).toEqual([{ name: 'a' }])
  })

  it('readStorageFile isJson=false 返回原始字符串', async () => {
    const m = await loadModule({ storage: { 'boss-local-storage.json': 'raw-text-payload' } })
    expect(m.readStorageFile('boss-local-storage.json', { isJson: false })).toBe('raw-text-payload')
  })

  it('readStorageFile 文件损坏时删除并用模板重建，返回默认内容', async () => {
    const m = await loadModule({ storage: { 'boss-cookies.json': '<<broken>>' } })
    const result = m.readStorageFile('boss-cookies.json')
    expect(result).toEqual(readTemplate('default-storage-file/boss-cookies.json'))
    expect(() => readJson(path.join(ctx.storageDir, 'boss-cookies.json'))).not.toThrow()
  })

  it('writeStorageFile 默认写 JSON，可回读', async () => {
    const m = await loadModule()
    await m.writeStorageFile('boss-cookies.json', [{ k: 'v' }])
    expect(readJson(path.join(ctx.storageDir, 'boss-cookies.json'))).toEqual([{ k: 'v' }])
  })

  it('writeStorageFile isJson=false 写原始字符串', async () => {
    const m = await loadModule()
    await m.writeStorageFile('boss-local-storage.json', 'plain', { isJson: false })
    expect(fs.readFileSync(path.join(ctx.storageDir, 'boss-local-storage.json'), 'utf8')).toBe('plain')
  })

  it('getPublicDbFilePath 指向 storage/public.db', async () => {
    const m = await loadModule()
    expect(m.getPublicDbFilePath()).toBe(path.join(ctx.storageDir, 'public.db'))
  })
})

describe('common-job-condition-config 缺失时的一次性迁移', () => {
  it('存在旧 boss.json + target-company-list：将旧字段迁移进共用配置，并回写 boss.json', async () => {
    await loadModule({
      config: {
        'boss.json': {
          expectJobRegExpStr: 'java',
          expectCityList: [101],
          blockCompanyNameRegExpStr: 'bad',
          jobDetailRegExpMatchLogic: 2,
          isSageTimeEnabled: true
        },
        'target-company-list.json': ['companyA']
      }
    })
    const ccc = readJson(path.join(ctx.configDir, 'common-job-condition-config.json'))
    expect(ccc.expectCityList).toEqual([101])
    expect(ccc.blockCompanyNameRegExpStr).toBe('bad')
    expect(ccc.jobDetailRegExpMatchLogic).toBe(2)
    expect(ccc.expectCompanies).toEqual(['companyA'])
    // expectJobRegExpStr 在 name/type/desc 均空时回落到三者
    expect(ccc.expectJobNameRegExpStr).toBe('java')
    expect(ccc.expectJobTypeRegExpStr).toBe('java')
    expect(ccc.expectJobDescRegExpStr).toBe('java')

    // 迁移后 boss.json 补齐 fieldsForUseCommonConfig
    const boss = readJson(path.join(ctx.configDir, 'boss.json'))
    expect(boss.fieldsForUseCommonConfig).toEqual({})
  })

  it('旧 boss.json 已含 expectJobNameRegExpStr 时不触发 RegExpStr 回落覆盖', async () => {
    await loadModule({
      config: {
        'boss.json': {
          expectJobRegExpStr: 'x',
          expectJobNameRegExpStr: 'y'
        }
      }
    })
    const ccc = readJson(path.join(ctx.configDir, 'common-job-condition-config.json'))
    expect(ccc.expectJobNameRegExpStr).toBe('y')
  })

  it('common-job-condition-config 已存在时不再迁移，boss.json 保持原样', async () => {
    await loadModule({
      config: {
        'common-job-condition-config.json': { custom: true },
        'boss.json': { onlyOld: 1 }
      }
    })
    // 未被覆盖
    expect(readJson(path.join(ctx.configDir, 'common-job-condition-config.json'))).toEqual({ custom: true })
    // 未被回写补 fieldsForUseCommonConfig
    expect(readJson(path.join(ctx.configDir, 'boss.json'))).toEqual({ onlyOld: 1 })
  })
})
