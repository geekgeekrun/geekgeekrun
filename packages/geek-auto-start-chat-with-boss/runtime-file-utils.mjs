import fs from 'node:fs'
import fsPromise from 'node:fs/promises'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { applyBossConfigMigrations } from './boss-config-migration.mjs'

import defaultDingtalkConf from './default-config-file/dingtalk.json' assert {type: 'json'}
import defaultBossConf from './default-config-file/boss.json' assert {type: 'json'}
import defaultLlmConf from './default-config-file/llm.json' assert { type: 'json' }

import defaultBossCookieStorage from './default-storage-file/boss-cookies.json' assert { type: 'json' }
import defaultBossLocalStorageStorage from './default-storage-file/boss-local-storage.json' assert { type: 'json' }
import defaultJobNotSuitReasonCodeToTextCacheStorage from './default-storage-file/job-not-suit-reason-code-to-text-cache.json' assert { type: 'json' }
export const configFileNameList = ['boss.json', 'dingtalk.json', 'llm.json']

/**
 * Node 的 `JSON.parse` 不接受 BOM。配置文件由应用写入时没有 BOM，但用户/外部工具
 * 用带 BOM 的 UTF-8 保存过之后，读取会失败——`readConfigFile` 还会把它当成损坏文件
 * 删除并重建（用户配置直接丢失）。所有读入口统一剥掉 BOM。
 */
function stripBom(text) {
  return typeof text === 'string' && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

const defaultConfigFileContentMap = {
  'boss.json': JSON.stringify(defaultBossConf),
  'dingtalk.json': JSON.stringify(defaultDingtalkConf),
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
function readJsonIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return { ok: false, value: null }
    return { ok: true, value: JSON.parse(stripBom(fs.readFileSync(filePath, 'utf8'))) }
  } catch (err) {
    console.warn(`[runtime-file-utils] 读取 ${path.basename(filePath)} 失败，跳过迁移：`, err)
    return { ok: false, value: null }
  }
}

/**
 * 安全读取已退役的公司名单文件。
 *
 * 不走 readConfigFile：该文件已从配置清单移除，损坏时 readConfigFile 会删除它；
 * 这里只读取，保留用户备份。文件缺失或损坏均返回 null。
 */
export function readLegacyTargetCompanyListFile() {
  const result = readJsonIfExists(path.join(configFolderPath, 'target-company-list.json'))
  return Array.isArray(result.value) ? result.value : null
}

/**
 * 安全读取已退役的共享配置文件。
 *
 * 不走 readConfigFile：该文件已从模板表移除，损坏时 readConfigFile 会删除它；
 * 这里只读取，保留用户备份。
 */
export function readLegacyCommonConfigFile() {
  const result = readJsonIfExists(
    path.join(configFolderPath, 'common-job-condition-config.json')
  )
  if (
    !result.ok ||
    result.value === null ||
    typeof result.value !== 'object' ||
    Array.isArray(result.value)
  ) {
    return null
  }
  return result.value
}

/**
 * boss.json 启动迁移：公司名单版本迁移 + 共享配置退役合并。
 *
 * 只在 worker 启动时显式调用；UI 路径由 fetch-config-file-content 只读回填、
 * 保存时完成落盘。只写 boss.json，不写旧的 target-company-list.json。
 * 没有需要迁移的内容时返回 changed=false，不写盘。
 */
export function migrateBossConfigFile() {
  // 模拟运行读的是临时覆盖配置，不需要也不应该迁移真实 boss.json
  if (process.env.GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE?.trim()) {
    return { migrated: false, reason: 'override' }
  }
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

  const resolved = applyBossConfigMigrations(bossConfig, {
    legacyTargetCompanyList: readLegacyTargetCompanyListFile(),
    sharedCommonConfig: Object.hasOwn(bossConfig, 'fieldsForUseCommonConfig')
      ? readLegacyCommonConfigFile()
      : null
  })
  if (!resolved.changed) return { migrated: false, reason: 'up-to-date' }

  writeConfigFile('boss.json', resolved.bossConfig, { isSync: true })
  return {
    migrated: true,
    targetCompanyListMigrated: resolved.targetCompanyListMigrated,
    commonGroups: resolved.commonGroups,
    configVersion: resolved.bossConfig.configVersion
  }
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
  if (fileName === 'boss.json') {
    const overridePath = process.env.GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE?.trim()
    if (overridePath) {
      try {
        return JSON.parse(stripBom(fs.readFileSync(overridePath, 'utf8')))
      } catch {
        // 覆盖文件损坏时退回真实配置，避免 worker 直接崩在读取阶段
      }
    }
  }
  const joinedPath = path.join(configFolderPath, fileName)
  if (!fs.existsSync(
    joinedPath
  )) {
    ensureConfigFileExist()
  }

  let o
  try {
    o = JSON.parse(
      stripBom(fs.readFileSync(joinedPath, 'utf8'))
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
    const content = fs.readFileSync(joinedPath, 'utf8')
    if (isJson) {
      o = JSON.parse(stripBom(content))
    }
    else {
      o = content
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