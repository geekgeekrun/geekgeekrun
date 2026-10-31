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
      'llm.json'
    ])
  })
})

describe('首次初始化', () => {
  it('模块加载不再创建共享配置文件', async () => {
    await loadModule()
    expect(fs.existsSync(path.join(ctx.configDir, 'common-job-condition-config.json'))).toBe(false)
  })

  it('ensureConfigFileExist 用模板补齐所有缺失的配置文件', async () => {
    const m = await loadModule()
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
    expect(fs.existsSync(path.join(ctx.configDir, 'common-job-condition-config.json'))).toBe(false)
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
    const m = await loadModule({ config: { 'boss.json': { foo: 42 } } })
    expect(m.readConfigFile('boss.json')).toEqual({ foo: 42 })
  })

  it('已登记文件缺失时用模板重建并返回默认内容', async () => {
    const m = await loadModule()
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

async function importCurrentHome() {
  vi.resetModules()
  return import('./runtime-file-utils.mjs')
}

const sharedConfigPath = () => path.join(ctx.configDir, 'common-job-condition-config.json')
const bossConfigPath = () => path.join(ctx.configDir, 'boss.json')
const targetCompanyListPath = () => path.join(ctx.configDir, 'target-company-list.json')

async function loadAndMigrate(opts) {
  const m = await loadModule(opts)
  const result = m.migrateRetiredCommonJobConditionConfig()
  return { m, result }
}

describe('共享配置退役时的一次性合并迁移', () => {
  it('模块加载不自动迁移，显式调用才迁移', async () => {
    const m = await loadModule({
      config: {
        'boss.json': {
          expectCityList: ['旧'],
          fieldsForUseCommonConfig: { city: true }
        },
        'common-job-condition-config.json': { expectCityList: ['新'] }
      }
    })
    expect(readJson(bossConfigPath()).fieldsForUseCommonConfig).toEqual({ city: true })

    expect(m.migrateRetiredCommonJobConditionConfig()).toEqual({
      migrated: true,
      groups: ['city'],
      mergedCompanies: false
    })
    expect(readJson(bossConfigPath())).toEqual({ expectCityList: ['新'] })
  })

  it('全部字段组勾选：共享值写入私有配置，移除开关，保留共享文件', async () => {
    const shared = {
      expectCityList: ['北京', '上海'],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50,
      jobDetailRegExpMatchLogic: 2,
      expectJobNameRegExpStr: 'Java',
      expectJobTypeRegExpStr: '后端开发',
      expectJobDescRegExpStr: '微服务',
      blockCompanyNameRegExpStr: '外包',
      expectCompanies: [' 公司A ', '公司B', '']
    }
    const { m } = await loadAndMigrate({
      config: {
        'boss.json': {
          expectCityList: ['旧城市'],
          expectSalaryCalculateWay: 1,
          expectSalaryLow: 10,
          blockCompanyNameRegExpStr: '旧屏蔽',
          fieldsForUseCommonConfig: {
            city: true,
            salary: true,
            jobDetail: true,
            blockCompanyNameRegExpStr: true,
            expectCompanies: true
          }
        },
        'target-company-list.json': ['旧公司'],
        'common-job-condition-config.json': shared
      }
    })

    const boss = readJson(bossConfigPath())
    expect(boss.expectCityList).toEqual(['北京', '上海'])
    expect(boss.expectSalaryCalculateWay).toBe(2)
    expect(boss.expectSalaryLow).toBe(30)
    expect(boss.expectSalaryHigh).toBe(50)
    expect(boss.jobDetailRegExpMatchLogic).toBe(2)
    expect(boss.expectJobNameRegExpStr).toBe('Java')
    expect(boss.expectJobTypeRegExpStr).toBe('后端开发')
    expect(boss.expectJobDescRegExpStr).toBe('微服务')
    expect(boss.blockCompanyNameRegExpStr).toBe('外包')
    expect(boss).not.toHaveProperty('fieldsForUseCommonConfig')
    expect(boss).not.toHaveProperty('expectCompanies')

    expect(readJson(targetCompanyListPath())).toEqual(['公司A', '公司B'])
    // 共享文件保留
    expect(readJson(sharedConfigPath())).toEqual(shared)

    // 运行期只读私有配置：删掉共享文件后仍能读到合并值
    fs.rmSync(sharedConfigPath(), { force: true })
    expect(m.readConfigFile('boss.json').expectCityList).toEqual(['北京', '上海'])
    expect(m.readConfigFile('target-company-list.json')).toEqual(['公司A', '公司B'])
  })

  it('只勾选部分字段组：未勾选字段保持原值', async () => {
    await loadAndMigrate({
      config: {
        'boss.json': {
          expectCityList: ['北京'],
          expectJobNameRegExpStr: '旧正则',
          blockCompanyNameRegExpStr: '旧屏蔽',
          fieldsForUseCommonConfig: { salary: true, expectCompanies: true }
        },
        'target-company-list.json': ['旧公司'],
        'common-job-condition-config.json': {
          expectCityList: ['上海'],
          expectSalaryCalculateWay: 1,
          expectSalaryLow: 20,
          expectSalaryHigh: 40,
          expectJobNameRegExpStr: '新正则',
          blockCompanyNameRegExpStr: '新屏蔽',
          expectCompanies: ['新公司']
        }
      }
    })

    const boss = readJson(bossConfigPath())
    expect(boss.expectSalaryLow).toBe(20)
    expect(boss.expectSalaryHigh).toBe(40)
    expect(boss.expectCityList).toEqual(['北京'])
    expect(boss.expectJobNameRegExpStr).toBe('旧正则')
    expect(boss.blockCompanyNameRegExpStr).toBe('旧屏蔽')
    expect(boss).not.toHaveProperty('fieldsForUseCommonConfig')
    expect(readJson(targetCompanyListPath())).toEqual(['新公司'])
  })

  it('没有开关时不写盘', async () => {
    const { result } = await loadAndMigrate({
      config: {
        'boss.json': { foo: 42 },
        'common-job-condition-config.json': { expectCityList: ['北京'] }
      }
    })
    expect(result).toEqual({ migrated: false, reason: 'no-switch' })
    expect(readJson(bossConfigPath())).toEqual({ foo: 42 })
    expect(fs.existsSync(targetCompanyListPath())).toBe(false)
  })

  it('空开关或全假：只移除开关，不改业务字段', async () => {
    await loadAndMigrate({
      config: {
        'boss.json': {
          expectCityList: ['北京'],
          fieldsForUseCommonConfig: { city: false, salary: false }
        },
        'common-job-condition-config.json': { expectCityList: ['上海'] }
      }
    })
    expect(readJson(bossConfigPath())).toEqual({ expectCityList: ['北京'] })
  })

  it('共享文件缺失：不写业务字段，只移除开关', async () => {
    await loadAndMigrate({
      config: {
        'boss.json': {
          expectCityList: ['北京'],
          fieldsForUseCommonConfig: { city: true, expectCompanies: true }
        },
        'target-company-list.json': ['旧公司']
      }
    })
    expect(readJson(bossConfigPath())).toEqual({ expectCityList: ['北京'] })
    expect(readJson(targetCompanyListPath())).toEqual(['旧公司'])
  })

  it('共享文件损坏：不抛错、不写业务字段，只移除开关', async () => {
    await loadAndMigrate({
      config: {
        'boss.json': {
          expectSalaryLow: 10,
          fieldsForUseCommonConfig: { salary: true }
        },
        'common-job-condition-config.json': '{ 半截'
      }
    })
    expect(readJson(bossConfigPath())).toEqual({ expectSalaryLow: 10 })
    // 损坏文件不删除，保留人工恢复的可能
    expect(fs.readFileSync(sharedConfigPath(), 'utf8')).toBe('{ 半截')
  })

  it('重复加载保持幂等', async () => {
    const { m } = await loadAndMigrate({
      config: {
        'boss.json': {
          expectCityList: ['旧'],
          fieldsForUseCommonConfig: { city: true }
        },
        'common-job-condition-config.json': { expectCityList: ['新'] }
      }
    })
    const afterFirst = fs.readFileSync(bossConfigPath(), 'utf8')
    const second = await importCurrentHome()
    expect(readJson(bossConfigPath())).toEqual({ expectCityList: ['新'] })
    expect(fs.readFileSync(bossConfigPath(), 'utf8')).toBe(afterFirst)
    expect(second.migrateRetiredCommonJobConditionConfig()).toEqual({
      migrated: false,
      reason: 'no-switch'
    })
    expect(m.migrateRetiredCommonJobConditionConfig()).toEqual({
      migrated: false,
      reason: 'no-switch'
    })
  })

  it('写 boss.json 失败时保留开关，下次调用可重试', async () => {
    freshHome({
      config: {
        'boss.json': {
          expectSalaryLow: 10,
          fieldsForUseCommonConfig: { salary: true, expectCompanies: true }
        },
        'target-company-list.json': ['旧公司'],
        'common-job-condition-config.json': {
          expectSalaryLow: 30,
          expectCompanies: ['新公司']
        }
      }
    })
    const m = await importCurrentHome()
    const originalWrite = fs.writeFileSync
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation((file, ...args) => {
      if (String(file) === bossConfigPath()) throw new Error('disk full')
      return originalWrite.call(fs, file, ...args)
    })
    expect(() => m.migrateRetiredCommonJobConditionConfig()).toThrow('disk full')
    spy.mockRestore()

    // 公司名单已先写入，boss.json 因失败仍是旧内容且开关还在
    expect(readJson(targetCompanyListPath())).toEqual(['新公司'])
    expect(readJson(bossConfigPath())).toEqual({
      expectSalaryLow: 10,
      fieldsForUseCommonConfig: { salary: true, expectCompanies: true }
    })

    m.migrateRetiredCommonJobConditionConfig()
    const boss = readJson(bossConfigPath())
    expect(boss.expectSalaryLow).toBe(30)
    expect(boss).not.toHaveProperty('fieldsForUseCommonConfig')
  })
})
