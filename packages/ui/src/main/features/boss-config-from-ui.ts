import { hasOwn } from '@vue/shared'
import {
  ensureConfigFileExist,
  readConfigFile,
  readLegacyTargetCompanyListFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { completeCommonConfigMigration } from './common-config-migration'
import {
  applyTargetCompanyListMigration,
  finalizeBossConfigVersion,
  needsTargetCompanyListMigration
} from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-config-migration.mjs'

/**
 * 把配置页提交的表单合并成一份完整 boss.json。
 *
 * 保存配置、mock 筛选预览、模拟运行都走这里；只有真正保存时才落盘。
 */
export function buildBossConfigFromPayload(payload: Record<string, any>): Record<string, any> {
  ensureConfigFileExist()

  let bossConfig = readConfigFile('boss.json')
  // 保存前先完成公司名单版本迁移，再由表单值覆盖。
  if (needsTargetCompanyListMigration(bossConfig)) {
    bossConfig = applyTargetCompanyListMigration(bossConfig, readLegacyTargetCompanyListFile())
      .bossConfig
  }
  if (hasOwn(payload, 'anyCombineRecommendJobFilter')) {
    bossConfig.anyCombineRecommendJobFilter = payload.anyCombineRecommendJobFilter
  }
  delete bossConfig.expectJobRegExpStr
  if (hasOwn(payload, 'expectJobNameRegExpStr')) {
    bossConfig.expectJobNameRegExpStr = payload.expectJobNameRegExpStr
  }
  if (hasOwn(payload, 'expectJobTypeRegExpStr')) {
    bossConfig.expectJobTypeRegExpStr = payload.expectJobTypeRegExpStr
  }
  if (hasOwn(payload, 'expectJobDescRegExpStr')) {
    bossConfig.expectJobDescRegExpStr = payload.expectJobDescRegExpStr
  }
  if (hasOwn(payload, 'jobNotMatchStrategy')) {
    bossConfig.jobNotMatchStrategy = payload.jobNotMatchStrategy
  }
  if (hasOwn(payload, 'markAsNotActiveSelectedTimeRange')) {
    bossConfig.markAsNotActiveSelectedTimeRange = payload.markAsNotActiveSelectedTimeRange
  }
  if (hasOwn(payload, 'jobNotActiveStrategy')) {
    bossConfig.jobNotActiveStrategy = payload.jobNotActiveStrategy
  }
  if (hasOwn(payload, 'autoReminder')) {
    bossConfig.autoReminder = payload.autoReminder
  }

  if (hasOwn(payload, 'expectCityList')) {
    bossConfig.expectCityList = payload.expectCityList
  }
  if (hasOwn(payload, 'expectCityNotMatchStrategy')) {
    bossConfig.expectCityNotMatchStrategy = payload.expectCityNotMatchStrategy
  }
  if (hasOwn(payload, 'strategyScopeOptionWhenMarkJobCityNotMatch')) {
    bossConfig.strategyScopeOptionWhenMarkJobCityNotMatch =
      payload.strategyScopeOptionWhenMarkJobCityNotMatch
  }

  if (hasOwn(payload, 'expectSalaryTypeList')) {
    bossConfig.expectSalaryTypeList = Array.isArray(payload.expectSalaryTypeList)
      ? payload.expectSalaryTypeList.map(Number).filter((it: number) => Number.isInteger(it))
      : []
  }
  if (hasOwn(payload, 'expectSalaryCalculateWay')) {
    bossConfig.expectSalaryCalculateWay = payload.expectSalaryCalculateWay
  }
  for (const key of [
    'expectSalaryMonthYuanLow',
    'expectSalaryMonthYuanHigh',
    'expectSalaryWeekYuanLow',
    'expectSalaryWeekYuanHigh',
    'expectSalaryDayYuanLow',
    'expectSalaryDayYuanHigh',
    'expectSalaryHourYuanLow',
    'expectSalaryHourYuanHigh'
  ]) {
    if (hasOwn(payload, key)) bossConfig[key] = payload[key]
  }
  if (hasOwn(payload, 'expectSalaryNotMatchStrategy')) {
    bossConfig.expectSalaryNotMatchStrategy = payload.expectSalaryNotMatchStrategy
  }
  if (hasOwn(payload, 'strategyScopeOptionWhenMarkSalaryNotMatch')) {
    bossConfig.strategyScopeOptionWhenMarkSalaryNotMatch =
      payload.strategyScopeOptionWhenMarkSalaryNotMatch
  }
  if (hasOwn(payload, 'expectSalaryLow')) {
    bossConfig.expectSalaryLow = payload.expectSalaryLow
  }
  if (hasOwn(payload, 'expectSalaryHigh')) {
    bossConfig.expectSalaryHigh = payload.expectSalaryHigh
  }

  if (hasOwn(payload, 'expectWorkExpList')) {
    bossConfig.expectWorkExpList = payload.expectWorkExpList
  }
  if (hasOwn(payload, 'expectWorkExpNotMatchStrategy')) {
    bossConfig.expectWorkExpNotMatchStrategy = payload.expectWorkExpNotMatchStrategy
  }
  if (hasOwn(payload, 'strategyScopeOptionWhenMarkJobWorkExpNotMatch')) {
    bossConfig.strategyScopeOptionWhenMarkJobWorkExpNotMatch =
      payload.strategyScopeOptionWhenMarkJobWorkExpNotMatch
  }
  if (hasOwn(payload, 'jobDetailRegExpMatchLogic')) {
    bossConfig.jobDetailRegExpMatchLogic = payload.jobDetailRegExpMatchLogic
  }
  if (hasOwn(payload, 'isSkipEmptyConditionForCombineRecommendJobFilter')) {
    bossConfig.isSkipEmptyConditionForCombineRecommendJobFilter =
      payload.isSkipEmptyConditionForCombineRecommendJobFilter
  }
  if (hasOwn(payload, 'jobFilterMatchType')) {
    bossConfig.jobFilterMatchType = payload.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  }
  if (hasOwn(payload, 'jobFilterUseResume')) {
    bossConfig.jobFilterUseResume = payload.jobFilterUseResume === true
  }
  if (hasOwn(payload, 'jobFilterLlmPrompt')) {
    bossConfig.jobFilterLlmPrompt =
      typeof payload.jobFilterLlmPrompt === 'string' ? payload.jobFilterLlmPrompt.trim() : ''
  }
  if (hasOwn(payload, 'jobSourceList')) {
    bossConfig.jobSourceList = payload.jobSourceList
  }
  if (hasOwn(payload, 'combineRecommendJobFilterType')) {
    bossConfig.combineRecommendJobFilterType = payload.combineRecommendJobFilterType
  }
  if (hasOwn(payload, 'staticCombineRecommendJobFilterConditions')) {
    bossConfig.staticCombineRecommendJobFilterConditions =
      payload.staticCombineRecommendJobFilterConditions
  }
  if (hasOwn(payload, 'isSageTimeEnabled')) {
    bossConfig.isSageTimeEnabled = payload.isSageTimeEnabled
  }
  if (hasOwn(payload, 'sageTimeOpTimes')) {
    bossConfig.sageTimeOpTimes = payload.sageTimeOpTimes
  }
  if (hasOwn(payload, 'sageTimePauseMinute')) {
    bossConfig.sageTimePauseMinute = payload.sageTimePauseMinute
  }
  if (hasOwn(payload, 'blockCompanyNameRegExpStr')) {
    bossConfig.blockCompanyNameRegExpStr = payload.blockCompanyNameRegExpStr
  }
  if (hasOwn(payload, 'blockCompanyNameRegMatchStrategy')) {
    bossConfig.blockCompanyNameRegMatchStrategy = payload.blockCompanyNameRegMatchStrategy
  }
  if (hasOwn(payload, 'expectCompanies')) {
    bossConfig.expectCompanies = (payload.expectCompanies ?? '')
      .split(',')
      .map((it: string) => it.trim())
      .filter(Boolean)
  }
  // 主配置页保存时完成共享配置退役迁移；催单页等不带此标记的保存不能删开关。
  completeCommonConfigMigration(bossConfig, payload)
  // 只有所有迁移都处理完（开关已不存在）才写 configVersion。
  return finalizeBossConfigVersion(bossConfig).bossConfig
}
