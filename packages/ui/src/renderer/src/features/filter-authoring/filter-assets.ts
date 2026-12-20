import type { FilterAsset, FilterAssetKind, FilterLibraryScope } from '@geekgeekrun/client-sdk'
import { getDaemonClient } from '../daemon-client'
import {
  hasSearchConditions,
  pickSearchConditions
} from '../JobSourceDragOrderer/search-conditions'

/** 正则/字符串表单里允许进入历史/收藏、以及允许从生成结果回填的字段。 */
export const FILTER_RULE_FIELD_KEYS = [
  'expectCompanies',
  'blockCompanyNameRegExpStr',
  'expectCityList',
  'expectSalaryTypeList',
  'expectSalaryLow',
  'expectSalaryHigh',
  'expectSalaryCalculateWay',
  'expectSalaryMonthYuanLow',
  'expectSalaryMonthYuanHigh',
  'expectSalaryWeekYuanLow',
  'expectSalaryWeekYuanHigh',
  'expectSalaryDayYuanLow',
  'expectSalaryDayYuanHigh',
  'expectSalaryHourYuanLow',
  'expectSalaryHourYuanHigh',
  'expectWorkExpList',
  'jobDetailRegExpMatchLogic',
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr',
  'markAsNotActiveSelectedTimeRange',
  'jobNotMatchStrategy',
  'jobNotActiveStrategy',
  'expectCityNotMatchStrategy',
  'strategyScopeOptionWhenMarkJobCityNotMatch',
  'expectSalaryNotMatchStrategy',
  'strategyScopeOptionWhenMarkSalaryNotMatch',
  'expectWorkExpNotMatchStrategy',
  'strategyScopeOptionWhenMarkJobWorkExpNotMatch',
  'blockCompanyNameRegMatchStrategy'
] as const

export type FilterRuleFields = Partial<Record<(typeof FILTER_RULE_FIELD_KEYS)[number], unknown>>

function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  return value !== null && value !== undefined && String(value).trim() !== ''
}

/** 只把非空字段写进快照，回填时不会清空未包含的字段。 */
export function pickFilterRuleFields(form: Record<string, unknown>): FilterRuleFields {
  const result: Record<string, unknown> = {}
  for (const key of FILTER_RULE_FIELD_KEYS) {
    if (hasValue(form[key])) result[key] = form[key]
  }
  return result as FilterRuleFields
}

/** 应用生成/历史字段；只覆盖 fields 自己的键。 */
export function applyFilterRuleFields(
  form: Record<string, unknown>,
  fields: Record<string, unknown>
): string[] {
  const applied: string[] = []
  for (const key of FILTER_RULE_FIELD_KEYS) {
    if (!(key in fields)) continue
    form[key] = fields[key]
    applied.push(key)
  }
  return applied
}

export function parseFilterAssetContent(asset: FilterAsset): Record<string, unknown> {
  if (asset.kind === 'prompt') return { prompt: String(asset.content ?? '') }
  if (asset.content && typeof asset.content === 'object' && !Array.isArray(asset.content)) {
    return asset.content
  }
  return {}
}

export async function listFilterAssets(
  scope: FilterLibraryScope,
  kind: FilterAssetKind
): Promise<FilterAsset[]> {
  const client = await getDaemonClient()
  return client.listFilterAssets(scope, kind)
}

export async function saveFilterAsset(
  scope: FilterLibraryScope,
  kind: FilterAssetKind,
  content: string | Record<string, unknown>
): Promise<FilterAsset> {
  const client = await getDaemonClient()
  return client.saveFilterAsset(scope, kind, content)
}

export async function useFilterAsset(scope: FilterLibraryScope, id: string): Promise<FilterAsset> {
  const client = await getDaemonClient()
  return client.useFilterAsset(scope, id)
}

export async function deleteFilterAsset(scope: FilterLibraryScope, id: string): Promise<void> {
  const client = await getDaemonClient()
  await client.deleteFilterAsset(scope, id)
}

export async function savePromptHistory(prompt: string): Promise<void> {
  if (!prompt.trim()) return
  try {
    await saveFilterAsset('history', 'prompt', prompt.trim())
  } catch (err) {
    console.warn('[filter-authoring] 保存 Prompt 历史失败', err)
  }
}

export async function saveRegexHistory(form: Record<string, unknown>): Promise<void> {
  const fields = pickFilterRuleFields(form)
  if (!Object.keys(fields).length) return
  try {
    await saveFilterAsset('history', 'regex', fields as Record<string, unknown>)
  } catch (err) {
    console.warn('[filter-authoring] 保存正则历史失败', err)
  }
}

/** 把主配置页当前搜索条件写入历史；默认模板不算有值，不制造空历史。 */
export async function saveSearchHistory(form: Record<string, unknown>): Promise<void> {
  const snapshot = pickSearchConditions(form)
  if (!hasSearchConditions(snapshot)) return
  await saveSearchHistorySnapshot(snapshot)
}

/** 把指定搜索条件快照写入历史（不做默认值过滤，供向导保存旧条件使用）。 */
export async function saveSearchHistorySnapshot(snapshot: unknown): Promise<void> {
  try {
    await saveFilterAsset(
      'history',
      'search',
      pickSearchConditions(snapshot as Record<string, unknown>) as unknown as Record<string, unknown>
    )
  } catch (err) {
    console.warn('[filter-authoring] 保存搜索条件历史失败', err)
  }
}

const CITY_EXP_COMPANY_FILTER_KEYS = ['expectCompanies', 'expectCityList', 'expectWorkExpList']
const TEXT_FILTER_KEYS = [
  'blockCompanyNameRegExpStr',
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr'
]
const SALARY_AMOUNT_FILTER_KEYS = [
  'expectSalaryLow',
  'expectSalaryHigh',
  'expectSalaryMonthYuanLow',
  'expectSalaryMonthYuanHigh',
  'expectSalaryWeekYuanLow',
  'expectSalaryWeekYuanHigh',
  'expectSalaryDayYuanLow',
  'expectSalaryDayYuanHigh',
  'expectSalaryHourYuanLow',
  'expectSalaryHourYuanHigh'
]
/** 月薪 K 与「本月活跃」是模板里的默认值，不算用户设置过的筛选条件。 */
const DEFAULT_SALARY_TYPE = 1
const DEFAULT_NOT_ACTIVE_RANGE = 7

function hasNonEmptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

function hasFiniteNumber(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return false
  return Number.isFinite(Number(value))
}

/**
 * 判断一份 boss.json 里是否有真正设置过的筛选条件。
 *
 * 模板默认值（月薪类型 [1]、活跃度 7、各种不合适处理策略）不算条件；
 * 只有城市/经验/公司、薪资、职位三正则、活跃度被改过时才算。用于在整体
 * 覆盖配置前决定是否值得把旧配置写进筛选历史，避免每台新机器都多出一条
 * 「全是默认值」的历史记录。
 */
export function hasFilterConditions(form: Record<string, unknown> | null | undefined): boolean {
  if (!form || typeof form !== 'object') return false
  if (CITY_EXP_COMPANY_FILTER_KEYS.some((key) => hasNonEmptyArray(form[key]))) return true
  if (TEXT_FILTER_KEYS.some((key) => hasText(form[key]))) return true
  if (SALARY_AMOUNT_FILTER_KEYS.some((key) => hasFiniteNumber(form[key]))) return true
  if (
    Array.isArray(form.expectSalaryTypeList) &&
    form.expectSalaryTypeList.some((it) => Number(it) !== DEFAULT_SALARY_TYPE)
  ) {
    return true
  }
  const activeRange = Number(form.markAsNotActiveSelectedTimeRange)
  if (Number.isFinite(activeRange) && activeRange > 0 && activeRange !== DEFAULT_NOT_ACTIVE_RANGE) {
    return true
  }
  return false
}

/**
 * 整体覆盖 boss.json 之前，把旧配置里的筛选条件与 Prompt 写进历史。
 *
 * 与主面板的 `recordFilterHistory` 不同，这里只快照**用户确实设置过**的正则
 * 条件；旧配置若只是模板默认值（例如首次安装），不会制造空历史。写入失败
 * 只打日志，不阻断向导保存。
 */
export async function savePreviousFilterHistory(
  form: Record<string, unknown> | null | undefined
): Promise<void> {
  if (!form || typeof form !== 'object') return
  await Promise.allSettled([
    savePromptHistory(String(form.jobFilterLlmPrompt ?? '')),
    hasFilterConditions(form) ? saveRegexHistory(form) : Promise.resolve()
  ])
}

/** 手动 Prompt→正则对话框的草稿 key；只存本地，不属于配置/历史。 */
export const FILTER_RULE_PROMPT_DRAFT_KEY = 'geekgeekrun.filter-rule-generator-prompt'

export function readFilterRulePromptDraft(): string {
  try {
    return globalThis.localStorage?.getItem(FILTER_RULE_PROMPT_DRAFT_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeFilterRulePromptDraft(value: string): void {
  try {
    globalThis.localStorage?.setItem(FILTER_RULE_PROMPT_DRAFT_KEY, value)
  } catch {
    // 隐私模式/配额不足时不阻断生成流程
  }
}

/** IPC 只接受可结构化克隆的普通对象；Vue reactive Proxy 必须先转 JSON。 */
export function toIpcPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
