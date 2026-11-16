import type { FilterAsset, FilterAssetKind, FilterLibraryScope } from '@geekgeekrun/client-sdk'
import { getDaemonClient } from '../daemon-client'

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
