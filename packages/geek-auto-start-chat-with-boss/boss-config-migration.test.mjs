import { describe, it, expect } from 'vitest'
import {
  CURRENT_BOSS_CONFIG_VERSION,
  applyBossConfigMigrations,
  applyTargetCompanyListMigration,
  finalizeBossConfigVersion,
  getBossConfigVersion,
  needsTargetCompanyListMigration,
  resolveBossConfigForDisplay
} from './boss-config-migration.mjs'

describe('版本判断', () => {
  it('缺失、0、非法值视为 0；正整数为版本号', () => {
    expect(getBossConfigVersion({})).toBe(0)
    expect(getBossConfigVersion({ configVersion: 0 })).toBe(0)
    expect(getBossConfigVersion({ configVersion: -1 })).toBe(0)
    expect(getBossConfigVersion({ configVersion: 'abc' })).toBe(0)
    expect(getBossConfigVersion({ configVersion: 1 })).toBe(1)
    expect(getBossConfigVersion({ configVersion: 2.5 })).toBe(0)
  })

  it('当前版本为 1；小于 1 需要迁移', () => {
    expect(CURRENT_BOSS_CONFIG_VERSION).toBe(1)
    expect(needsTargetCompanyListMigration({})).toBe(true)
    expect(needsTargetCompanyListMigration({ configVersion: 1 })).toBe(false)
    expect(needsTargetCompanyListMigration({ configVersion: 2 })).toBe(false)
  })
})

describe('applyTargetCompanyListMigration', () => {
  it('把旧公司名单写入 expectCompanies，但不单独写版本号', () => {
    const bossConfig = { expectCityList: ['北京'] }
    const result = applyTargetCompanyListMigration(bossConfig, [' A ', 'B', '', 42])
    expect(result.migrated).toBe(true)
    expect(result.bossConfig.expectCompanies).toEqual(['A', 'B'])
    expect(result.bossConfig).not.toHaveProperty('configVersion')
    expect(result.bossConfig.expectCityList).toEqual(['北京'])
    // 入参不被修改
    expect(bossConfig).toEqual({ expectCityList: ['北京'] })
  })

  it('旧文件缺失/损坏时保留已有 expectCompanies', () => {
    const result = applyTargetCompanyListMigration(
      { expectCompanies: ['已有公司'] },
      null
    )
    expect(result.bossConfig.expectCompanies).toEqual(['已有公司'])
    expect(result.bossConfig).not.toHaveProperty('configVersion')
  })

  it('旧文件缺失且没有已有值时写空数组', () => {
    const result = applyTargetCompanyListMigration({}, null)
    expect(result.bossConfig.expectCompanies).toEqual([])
    expect(result.bossConfig).not.toHaveProperty('configVersion')
  })

  it('版本号已满足时不再迁移', () => {
    const bossConfig = { configVersion: 1, expectCompanies: ['现有'] }
    const result = applyTargetCompanyListMigration(bossConfig, ['旧文件'])
    expect(result.migrated).toBe(false)
    expect(result.bossConfig.expectCompanies).toEqual(['现有'])
    expect(result.bossConfig.configVersion).toBe(1)
  })

  it('更高版本不被旧迁移覆盖', () => {
    const bossConfig = { configVersion: 2, expectCompanies: ['新结构'] }
    const result = applyTargetCompanyListMigration(bossConfig, ['旧文件'])
    expect(result.migrated).toBe(false)
    expect(result.bossConfig.expectCompanies).toEqual(['新结构'])
    expect(result.bossConfig.configVersion).toBe(2)
  })
})

describe('finalizeBossConfigVersion', () => {
  it('没有共享开关时写入当前版本', () => {
    const result = finalizeBossConfigVersion({ expectCompanies: ['公司'] })
    expect(result.versionWritten).toBe(true)
    expect(result.bossConfig.configVersion).toBe(1)
    expect(result.bossConfig.expectCompanies).toEqual(['公司'])
  })

  it('共享开关仍在时不写版本号', () => {
    const result = finalizeBossConfigVersion({
      fieldsForUseCommonConfig: { city: true },
      expectCompanies: ['公司']
    })
    expect(result.versionWritten).toBe(false)
    expect(result.bossConfig).not.toHaveProperty('configVersion')
    expect(result.bossConfig.fieldsForUseCommonConfig).toEqual({ city: true })
  })

  it('已是当前或更高版本时不重复写', () => {
    expect(finalizeBossConfigVersion({ configVersion: 1 }).versionWritten).toBe(false)
    const higher = finalizeBossConfigVersion({ configVersion: 2 })
    expect(higher.versionWritten).toBe(false)
    expect(higher.bossConfig.configVersion).toBe(2)
  })
})

describe('resolveBossConfigForDisplay', () => {
  it('版本小于 1 时用旧文件回填，但不写版本号', () => {
    const bossConfig = { expectCompanies: ['已有'] }
    const result = resolveBossConfigForDisplay(bossConfig, {
      legacyTargetCompanyList: ['旧 A', '旧 B']
    })
    expect(result.bossConfig.expectCompanies).toEqual(['旧 A', '旧 B'])
    expect(result.bossConfig).not.toHaveProperty('configVersion')
    expect(result.targetCompanyListMigrated).toBe(true)
  })

  it('版本已满足时不读旧文件', () => {
    const bossConfig = { configVersion: 1, expectCompanies: ['现有'] }
    const result = resolveBossConfigForDisplay(bossConfig, {
      legacyTargetCompanyList: ['旧文件']
    })
    expect(result.bossConfig.expectCompanies).toEqual(['现有'])
    expect(result.targetCompanyListMigrated).toBe(false)
  })

  it('共享配置的公司名单覆盖旧文件', () => {
    const bossConfig = { fieldsForUseCommonConfig: { expectCompanies: true } }
    const result = resolveBossConfigForDisplay(bossConfig, {
      legacyTargetCompanyList: ['旧文件'],
      sharedCommonConfig: { expectCompanies: ['共享公司'] }
    })
    expect(result.bossConfig.expectCompanies).toEqual(['共享公司'])
    expect(result.companiesFromCommon).toBe(true)
  })
})

describe('applyBossConfigMigrations', () => {
  it('同时迁移公司名单与共享配置，并移除开关', () => {
    const bossConfig = {
      fieldsForUseCommonConfig: { city: true, expectCompanies: true },
      expectCityList: ['旧城市']
    }
    const result = applyBossConfigMigrations(bossConfig, {
      legacyTargetCompanyList: ['旧公司'],
      sharedCommonConfig: { expectCityList: ['北京'], expectCompanies: ['共享公司'] }
    })
    expect(result.changed).toBe(true)
    expect(result.bossConfig.configVersion).toBe(1)
    expect(result.bossConfig.expectCityList).toEqual(['北京'])
    expect(result.bossConfig.expectCompanies).toEqual(['共享公司'])
    expect(result.bossConfig).not.toHaveProperty('fieldsForUseCommonConfig')
  })

  it('无版本迁移且无开关时不写盘', () => {
    const result = applyBossConfigMigrations(
      { configVersion: 1, expectCompanies: ['现有'] },
      { legacyTargetCompanyList: ['旧文件'] }
    )
    expect(result.changed).toBe(false)
    expect(result.bossConfig.expectCompanies).toEqual(['现有'])
  })

  it('只有空开关时也标记为需要写盘', () => {
    const result = applyBossConfigMigrations(
      { configVersion: 1, fieldsForUseCommonConfig: {} },
      {}
    )
    expect(result.changed).toBe(true)
    expect(result.bossConfig).not.toHaveProperty('fieldsForUseCommonConfig')
  })
})
