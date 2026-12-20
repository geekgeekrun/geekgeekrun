import { describe, expect, it } from 'vitest'
import { completeCommonConfigMigration } from './common-config-migration'
import { finalizeBossConfigVersion } from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-config-migration.mjs'

describe('completeCommonConfigMigration', () => {
  it('主配置页带标记时删除开关', () => {
    const bossConfig = { fieldsForUseCommonConfig: { city: true }, expectCityList: ['北京'] }
    expect(completeCommonConfigMigration(bossConfig, { __completeCommonConfigMigration: true })).toBe(
      true
    )
    expect(bossConfig).toEqual({ expectCityList: ['北京'] })
  })

  it('没有标记的保存（催单页）不删除开关', () => {
    const bossConfig = { fieldsForUseCommonConfig: { city: true } }
    expect(completeCommonConfigMigration(bossConfig, { autoReminder: {} })).toBe(false)
    expect(bossConfig.fieldsForUseCommonConfig).toEqual({ city: true })
  })

  it('标记不是 true 时不删除', () => {
    const bossConfig = { fieldsForUseCommonConfig: { city: true } }
    expect(completeCommonConfigMigration(bossConfig, { __completeCommonConfigMigration: 1 })).toBe(
      false
    )
    expect(bossConfig.fieldsForUseCommonConfig).toEqual({ city: true })
  })

  it('开关本来就不存在时返回 false', () => {
    const bossConfig = { expectCityList: ['北京'] }
    expect(completeCommonConfigMigration(bossConfig, { __completeCommonConfigMigration: true })).toBe(
      false
    )
    expect(bossConfig).toEqual({ expectCityList: ['北京'] })
  })

  it('催单页保存未处理开关时，保存链路不写 configVersion', () => {
    const bossConfig = {
      fieldsForUseCommonConfig: { city: true },
      expectCompanies: ['公司']
    }
    completeCommonConfigMigration(bossConfig, { autoReminder: {} })
    const finalized = finalizeBossConfigVersion(bossConfig).bossConfig
    expect(finalized).not.toHaveProperty('configVersion')
    expect(finalized.fieldsForUseCommonConfig).toEqual({ city: true })
  })

  it('主配置页保存移除开关后，保存链路写入 configVersion', () => {
    const bossConfig = {
      fieldsForUseCommonConfig: { city: true },
      expectCompanies: ['公司']
    }
    completeCommonConfigMigration(bossConfig, { __completeCommonConfigMigration: true })
    const finalized = finalizeBossConfigVersion(bossConfig).bossConfig
    expect(finalized.configVersion).toBe(1)
    expect(finalized).not.toHaveProperty('fieldsForUseCommonConfig')
  })
})
