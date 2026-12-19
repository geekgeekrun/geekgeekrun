import fs from 'node:fs'
import path from 'node:path'
import { readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import { normalizeJobFilterListBatchSize } from '@geekgeekrun/geek-auto-start-chat-with-boss/job-filter-batch-size.mjs'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { readResumeFileSafe } from './resumeEditor/library'
import { isOobeComplete } from './oobe/state'
import { getUiAnalyticsClient } from '../utils/gtag'

let lastSnapshotKey = ''

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {}
}

function countSchedules(): number {
  try {
    const filePath = path.join(getRuntimeFolderPath(), 'config', 'schedules.json')
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    if (Array.isArray(parsed)) return parsed.length
    return Array.isArray(parsed?.schedules) ? parsed.schedules.length : 0
  } catch {
    return 0
  }
}

function countEnabledResumes(): number {
  try {
    const entries = readResumeFileSafe()
    return Array.isArray(entries) ? entries.filter((entry) => entry?.enabled === true).length : 0
  } catch {
    return 0
  }
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/** 从现有配置文件派生白名单配置快照（不含任何自由文本/正则内容/密钥）。 */
export function buildAppStateSnapshot(): Record<string, any> {
  const boss = asRecord(readConfigFile('boss.json'))
  const dingtalk = asRecord(readConfigFile('dingtalk.json'))
  let llmList: any[] = []
  try {
    const raw = readConfigFile('llm.json')
    llmList = Array.isArray(raw) ? raw : []
  } catch {
    llmList = []
  }
  const jobSourceList = Array.isArray(boss.jobSourceList) ? boss.jobSourceList : []
  const jobSourceEnabledCount = jobSourceList.filter((item: any) => {
    if (!item || typeof item !== 'object') return false
    if (item.enabled === false || item.isEnabled === false) return false
    if (item.enabled === true || item.isEnabled === true) return true
    return false
  }).length
  return {
    match_type: boss.jobFilterMatchType === 'ai' ? 'ai' : 'regex',
    llm_configured: pickUsableLlmConfig(llmList) !== null,
    llm_model_count: Array.isArray(llmList) ? llmList.length : 0,
    enabled_resume_count: countEnabledResumes(),
    job_source_enabled_count: jobSourceEnabledCount,
    salary_type_count: Array.isArray(boss.expectSalaryTypeList)
      ? boss.expectSalaryTypeList.length
      : 0,
    work_exp_count: Array.isArray(boss.expectWorkExpList) ? boss.expectWorkExpList.length : 0,
    city_count: Array.isArray(boss.expectCityList) ? boss.expectCityList.length : 0,
    active_time_range: Number.isFinite(Number(boss.markAsNotActiveSelectedTimeRange))
      ? Number(boss.markAsNotActiveSelectedTimeRange)
      : 0,
    use_resume_for_ai: boss.jobFilterUseResume === true,
    job_filter_list_batch_size: normalizeJobFilterListBatchSize(boss.jobFilterListBatchSize),
    sage_time_enabled: boss.isSageTimeEnabled !== false,
    dingtalk_enabled: Boolean(
      typeof dingtalk.groupRobotAccessToken === 'string' && dingtalk.groupRobotAccessToken.trim()
    ),
    schedule_count: countSchedules(),
    oobe_completed: isOobeComplete(),
    has_expect_company: hasText(boss.expectCompanies),
    has_expect_job_name_regex: hasText(boss.expectJobNameRegExpStr),
    has_expect_job_type_regex: hasText(boss.expectJobTypeRegExpStr),
    has_expect_job_desc_regex: hasText(boss.expectJobDescRegExpStr),
    has_block_company_regex: hasText(boss.blockCompanyNameRegExpStr)
  }
}

export function emitAppStateSnapshotIfChanged(): void {
  try {
    const snapshot = buildAppStateSnapshot()
    const key = JSON.stringify(snapshot)
    if (key === lastSnapshotKey) return
    lastSnapshotKey = key
    const client = getUiAnalyticsClient()
    if (!client.enabled) return
    client.track('app_state_snapshot', snapshot)
  } catch {
    // 配置快照失败不影响配置加载/保存
  }
}

export function __resetSnapshotDedupeForTest(): void {
  lastSnapshotKey = ''
}
