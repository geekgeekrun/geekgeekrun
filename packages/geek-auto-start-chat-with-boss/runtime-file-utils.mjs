import fs from 'node:fs'
import fsPromise from 'node:fs/promises'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

import defaultDingtalkConf from './default-config-file/dingtalk.json' assert {type: 'json'}
import defaultBossConf from './default-config-file/boss.json' assert {type: 'json'}
import defaultTargetCompanyListConf from './default-config-file/target-company-list.json' assert {type: 'json'}
import defaultLlmConf from './default-config-file/llm.json' assert { type: 'json' }

import defaultBossCookieStorage from './default-storage-file/boss-cookies.json' assert { type: 'json' }
import defaultBossLocalStorageStorage from './default-storage-file/boss-local-storage.json' assert { type: 'json' }
import defaultJobNotSuitReasonCodeToTextCacheStorage from './default-storage-file/job-not-suit-reason-code-to-text-cache.json' assert { type: 'json' }
export const configFileNameList = ['boss.json', 'dingtalk.json', 'target-company-list.json', 'llm.json']

const defaultConfigFileContentMap = {
  'boss.json': JSON.stringify(defaultBossConf),
  'dingtalk.json': JSON.stringify(defaultDingtalkConf),
  'target-company-list.json': JSON.stringify(defaultTargetCompanyListConf),
  'llm.json': JSON.stringify(defaultLlmConf)
}
const runtimeFolderPath = getRuntimeFolderPath()
export const configFolderPath = path.join(
  runtimeFolderPath,
  'config'
)
export const writeConfigFile = (fileName, content, { isSync } = {}) => {
  const filePath = path.join(configFolderPath, fileName)
  const fileContent = JSON.stringify(content)
  if (isSync) {
    fs.writeFileSync(filePath, fileContent)
    return
  }
  return fsPromise.writeFile(filePath, fileContent)
}
const COMMON_CONFIG_FIELD_GROUPS = {
  city: (shared) => ({
    expectCityList: Array.isArray(shared.expectCityList) ? shared.expectCityList : []
  }),
  salary: (shared) => ({
    expectSalaryCalculateWay: shared.expectSalaryCalculateWay ?? 1,
    expectSalaryLow: shared.expectSalaryLow ?? null,
    expectSalaryHigh: shared.expectSalaryHigh ?? null
  }),
  jobDetail: (shared) => ({
    jobDetailRegExpMatchLogic: shared.jobDetailRegExpMatchLogic ?? 1,
    expectJobNameRegExpStr: shared.expectJobNameRegExpStr ?? '',
    expectJobTypeRegExpStr: shared.expectJobTypeRegExpStr ?? '',
    expectJobDescRegExpStr: shared.expectJobDescRegExpStr ?? ''
  }),
  blockCompanyNameRegExpStr: (shared) => ({
    blockCompanyNameRegExpStr: shared.blockCompanyNameRegExpStr ?? ''
  })
}

function readJsonIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return { ok: false, value: null }
    return { ok: true, value: JSON.parse(fs.readFileSync(filePath, 'utf8')) }
  } catch (err) {
    console.warn(
      `[runtime-file-utils] 读取 ${path.basename(filePath)} 失败，跳过共享配置合并：`,
      err
    )
    return { ok: false, value: null }
  }
}

/**
 * 共享配置退役迁移：把曾经生效的共享值合并回各流程私有配置。
 *
 * 顺序：先写 target-company-list.json，最后写 boss.json（并移除
 * fieldsForUseCommonConfig）。开关是"迁移完成"的标记，最后移除；中途失败时
 * 下次加载仍会重试。共享文件本身保留，作为迁移前的备份。
 */
export function migrateRetiredCommonJobConditionConfig() {
  const bossPath = path.join(configFolderPath, 'boss.json')
  if (!fs.existsSync(bossPath)) return { migrated: false, reason: 'no-boss-config' }

  const bossRead = readJsonIfExists(bossPath)
  const bossConfig = bossRead.value
  if (
    !bossRead.ok ||
    bossConfig === null ||
    typeof bossConfig !== 'object' ||
    Array.isArray(bossConfig)
  ) {
    return { migrated: false, reason: 'invalid-boss-config' }
  }
  if (!Object.hasOwn(bossConfig, 'fieldsForUseCommonConfig')) {
    return { migrated: false, reason: 'no-switch' }
  }

  const switches = bossConfig.fieldsForUseCommonConfig
  const switchMap =
    switches && typeof switches === 'object' && !Array.isArray(switches) ? switches : {}
  const groups = Object.keys(COMMON_CONFIG_FIELD_GROUPS).filter((key) => !!switchMap[key])
  const useCommonCompanies = !!switchMap.expectCompanies

  let shared = null
  if (groups.length || useCommonCompanies) {
    const sharedRead = readJsonIfExists(
      path.join(configFolderPath, 'common-job-condition-config.json')
    )
    if (
      sharedRead.ok &&
      sharedRead.value !== null &&
      typeof sharedRead.value === 'object' &&
      !Array.isArray(sharedRead.value)
    ) {
      shared = sharedRead.value
    }
  }

  if (useCommonCompanies && shared) {
    const expectedCompanies = Array.isArray(shared.expectCompanies)
      ? shared.expectCompanies
          .filter((it) => typeof it === 'string')
          .map((it) => it.trim())
          .filter(Boolean)
      : []
    writeConfigFile('target-company-list.json', expectedCompanies, { isSync: true })
  }

  if (shared) {
    for (const group of groups) {
      Object.assign(bossConfig, COMMON_CONFIG_FIELD_GROUPS[group](shared))
    }
  }
  delete bossConfig.fieldsForUseCommonConfig
  writeConfigFile('boss.json', bossConfig, { isSync: true })

  return {
    migrated: true,
    groups,
    mergedCompanies: useCommonCompanies && !!shared
  }
}

try {
  migrateRetiredCommonJobConditionConfig()
} catch (err) {
  console.warn('[runtime-file-utils] 共享配置迁移失败，将在下次启动重试：', err)
}

const ensureRuntimeFolderPathExist = () => {
  if (!fs.existsSync(runtimeFolderPath)) {
    fs.mkdirSync(runtimeFolderPath)
  }
  ;['config', 'storage'].forEach(dirPath => {
    if (!fs.existsSync(
      path.join(runtimeFolderPath, dirPath)
    )) {
      fs.mkdirSync(
        path.join(runtimeFolderPath, dirPath)
      )
    }
  })
}
export const ensureConfigFileExist = () => {
  ensureRuntimeFolderPathExist()
  ;configFileNameList.forEach(
    fileName => {
      if (!fs.existsSync(
        path.join(configFolderPath, fileName)
      )) {
        fs.writeFileSync(
          path.join(configFolderPath, fileName),
          defaultConfigFileContentMap[fileName]
        )
      }
    }
  )
}

export const readConfigFile = (fileName) => {
  const joinedPath = path.join(configFolderPath, fileName)
  if (!fs.existsSync(
    joinedPath
  )) {
    ensureConfigFileExist()
  }

  let o
  try {
    o = JSON.parse(
      fs.readFileSync(joinedPath)
    )
  } catch {
    fs.existsSync(joinedPath) && fs.unlinkSync(joinedPath)
    if (defaultConfigFileContentMap[fileName]) {
      ensureConfigFileExist()
      o = JSON.parse(defaultConfigFileContentMap[fileName])
    } else {
      o = null
    }
  }

  return o
}

export const storageFilePath = path.join(
  runtimeFolderPath,
  'storage'
)
export const storageFileNameList = ['boss-cookies.json', 'boss-local-storage.json', 'job-not-suit-reason-code-to-text-cache.json']

const defaultStorageFileContentMap = {
  'boss-cookies.json': JSON.stringify(defaultBossCookieStorage),
  'boss-local-storage.json': JSON.stringify(defaultBossLocalStorageStorage),
  'job-not-suit-reason-code-to-text-cache.json': JSON.stringify(defaultJobNotSuitReasonCodeToTextCacheStorage)
}
export const ensureStorageFileExist = () => {
  ensureRuntimeFolderPathExist()
  ;storageFileNameList.forEach(
    fileName => {
      if (!fs.existsSync(
        path.join(storageFilePath, fileName)
      )) {
        fs.writeFileSync(
          path.join(storageFilePath, fileName),
          defaultStorageFileContentMap[fileName]
        )
      }
    }
  )
}

export const readStorageFile = (fileName, { isJson } = {}) => {
  isJson = isJson ?? true
  const joinedPath = path.join(storageFilePath, fileName)

  if (!fs.existsSync(
    joinedPath
  )) {
    ensureStorageFileExist()
  }

  let o
  try {
    const content = fs.readFileSync(joinedPath)
    if (isJson) {
      o = JSON.parse(content)
    }
    else {
      o = content.toString()
    }
  } catch {
    fs.existsSync(joinedPath) && fs.unlinkSync(joinedPath)
    ensureStorageFileExist()
    if (isJson) {
      o = JSON.parse(defaultStorageFileContentMap[fileName] ?? 'null')
    }
    else {
      o = defaultStorageFileContentMap[fileName] ?? null
    }
  }

  return o
}

export const writeStorageFile = async (fileName, content, { isJson } = {}) => {
  isJson = isJson ?? true
  const filePath = path.join(storageFilePath, fileName)
  let fileContent
  if (isJson) {
    fileContent = JSON.stringify(content)
  } else {
    fileContent = content
  }
  return fsPromise.writeFile(
    filePath,
    fileContent
  )
}

export const getPublicDbFilePath = () => {
  return path.join(storageFilePath, 'public.db')
}