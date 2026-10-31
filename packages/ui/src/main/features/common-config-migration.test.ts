import { describe, expect, it } from 'vitest'
import { completeCommonConfigMigration } from './common-config-migration'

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
})
