import { hasOwn } from '@vue/shared'
import defaultBossConfigJson from '@geekgeekrun/geek-auto-start-chat-with-boss/default-config-file/boss.json'
import { NOT_SUIT_CONFIG_DEFAULTS } from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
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
import { normalizeJobFilterListBatchSize } from '@geekgeekrun/geek-auto-start-chat-with-boss/job-filter-batch-size.mjs'

/**
 * 把配置页提交的表单合并成一份完整 boss.json。
 *
 * 保存配置、mock 筛选预览、模拟运行都走这里；只有真正保存时才落盘。
 */
export function buildBossConfigFromPayload(
  payload: Record<string, any>,
  baseConfig?: Record<string, any>
): Record<string, any> {
  ensureConfigFileExist()

  let bossConfig = baseConfig
    ? (JSON.parse(JSON.stringify(baseConfig)) as Record<string, any>)
    : readConfigFile('boss.json')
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
  if (hasOwn(payload, 'jobFilterListBatchSize')) {
    // 无效值（非正整数、0）一律回落默认 15，落盘保持干净值
    bossConfig.jobFilterListBatchSize = normalizeJobFilterListBatchSize(
      payload.jobFilterListBatchSize
    )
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

/**
 * OOBE 完成时用「模板默认值 + 向导字段」整体覆盖 boss.json。
 *
 * 与主配置页的保存不同：这里不读旧配置，所有未在向导中出现的字段都回到模板默认值
 * （公司白名单清空、职位来源恢复默认、活跃度/摸鱼模式恢复默认等）。空字段同样回落默认。
 */
export function buildCompleteBossConfigFromPayload(
  payload: Record<string, any>
): Record<string, any> {
  const normalized = { ...payload }
  if (
    !Array.isArray(normalized.expectSalaryTypeList) ||
    normalized.expectSalaryTypeList.length === 0
  ) {
    normalized.expectSalaryTypeList = [1]
  }
  if (
    normalized.jobFilterMatchType === 'ai' &&
    !String(normalized.jobFilterLlmPrompt ?? '').trim()
  ) {
    normalized.jobFilterMatchType = 'regex'
    normalized.jobFilterLlmPrompt = ''
  }

  const base = JSON.parse(JSON.stringify(defaultBossConfigJson)) as Record<string, any>
  Object.assign(base, NOT_SUIT_CONFIG_DEFAULTS)
  return buildBossConfigFromPayload(normalized, base)
}
