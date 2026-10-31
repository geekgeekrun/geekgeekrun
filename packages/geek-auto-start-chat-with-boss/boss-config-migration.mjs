/**
 * boss.json 配置版本与公司名单迁移。
 *
 * 纯函数：不碰文件系统，供 runtime-file-utils 的文件迁移、UI 主进程回填与
 * 保存处理器共用。未来 boss.json 结构变化时递增 CURRENT_BOSS_CONFIG_VERSION
 * 并在这里追加迁移步骤。
 */

import { applyLegacyCommonConfig } from './common-job-condition-migration.mjs'

export const CURRENT_BOSS_CONFIG_VERSION = 1

export function getBossConfigVersion(bossConfig) {
  const version = Number(bossConfig?.configVersion)
  return Number.isInteger(version) && version > 0 ? version : 0
}

export function needsTargetCompanyListMigration(bossConfig) {
  return getBossConfigVersion(bossConfig) < CURRENT_BOSS_CONFIG_VERSION
}

export function normalizeCompanyList(value) {
  return Array.isArray(value)
    ? value
        .filter((it) => typeof it === 'string')
        .map((it) => it.trim())
        .filter(Boolean)
    : []
}

/**
 * UI 读取时的只读回填：把旧公司名单与共享配置解析进返回的 boss 配置。
 * MUST NOT 修改 configVersion——版本号只在真正写盘时由保存/worker 迁移写入。
 */
export function resolveBossConfigForDisplay(
  bossConfig,
  { legacyTargetCompanyList, sharedCommonConfig } = {}
) {
  const resolved = { ...bossConfig }
  const targetCompanyListMigrated = needsTargetCompanyListMigration(bossConfig)

  if (targetCompanyListMigrated) {
    resolved.expectCompanies = Array.isArray(legacyTargetCompanyList)
      ? normalizeCompanyList(legacyTargetCompanyList)
      : normalizeCompanyList(resolved.expectCompanies)
  }

  const common = applyLegacyCommonConfig(resolved, sharedCommonConfig)
  return {
    bossConfig: common.bossConfig,
    targetCompanyListMigrated,
    commonGroups: common.groups,
    companiesFromCommon: common.companiesApplied
  }
}

/**
 * 写入前的公司名单迁移：仅当 configVersion < 1 时把旧公司名单写进
 * boss.expectCompanies。**不写版本号**——版本号要等所有迁移步骤完成。
 */
export function applyTargetCompanyListMigration(bossConfig, legacyTargetCompanyList) {
  if (!needsTargetCompanyListMigration(bossConfig)) {
    return { bossConfig: { ...bossConfig }, migrated: false }
  }
  const companies = Array.isArray(legacyTargetCompanyList)
    ? normalizeCompanyList(legacyTargetCompanyList)
    : normalizeCompanyList(bossConfig?.expectCompanies)
  return {
    bossConfig: {
      ...bossConfig,
      expectCompanies: companies
    },
    migrated: true
  }
}

/**
 * 全部迁移完成后的版本收尾：只有配置里不再有 `fieldsForUseCommonConfig`
 * 时才写入当前版本。共享配置迁移未完成的保存（如催单页）不得提前写版本。
 */
export function finalizeBossConfigVersion(bossConfig) {
  if (Object.hasOwn(bossConfig ?? {}, 'fieldsForUseCommonConfig')) {
    return { bossConfig: { ...bossConfig }, versionWritten: false }
  }
  if (getBossConfigVersion(bossConfig) >= CURRENT_BOSS_CONFIG_VERSION) {
    return { bossConfig: { ...bossConfig }, versionWritten: false }
  }
  return {
    bossConfig: { ...bossConfig, configVersion: CURRENT_BOSS_CONFIG_VERSION },
    versionWritten: true
  }
}

/**
 * worker 启动时的完整迁移：公司名单版本迁移 + 共享配置退役合并。
 * 返回 `changed` 表示是否需要写 boss.json；不写 target-company-list.json。
 */
export function applyBossConfigMigrations(
  bossConfig,
  { legacyTargetCompanyList, sharedCommonConfig } = {}
) {
  const target = applyTargetCompanyListMigration(bossConfig, legacyTargetCompanyList)
  const hadCommonSwitch = Object.hasOwn(target.bossConfig, 'fieldsForUseCommonConfig')
  const common = applyLegacyCommonConfig(target.bossConfig, sharedCommonConfig)
  const withoutSwitch = { ...common.bossConfig }
  delete withoutSwitch.fieldsForUseCommonConfig
  const finalized = finalizeBossConfigVersion(withoutSwitch)

  return {
    bossConfig: finalized.bossConfig,
    changed: target.migrated || hadCommonSwitch || finalized.versionWritten,
    targetCompanyListMigrated: target.migrated,
    commonGroups: common.groups,
    companiesFromCommon: common.companiesApplied
  }
}
