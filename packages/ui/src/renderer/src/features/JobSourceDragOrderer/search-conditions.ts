/**
 * 搜索条件（职位来源 + BOSS 推荐筛选组合）的快照、回填与摘要。
 *
 * 主配置页表单、`boss.json` 配置与历史/收藏记录之间用同一份配置形态快照互通：
 * - jobSourceList 去 label，保留 children（搜索关键词）；
 * - 固定组合条件归一为 city / salary / experience / degree / industry / scale 六键；
 * - 自由组合条件归一为六个数组；
 * - 遍历方式与跳过初始空条件开关原样保留。
 */

import jobFilterConditions from '@geekgeekrun/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json'
import industryFilterExemption from '@geekgeekrun/geek-auto-start-chat-with-boss/internal-config/job-filter-industry-filter-exemption-20241002.json'
import { CombineRecommendJobFilterType } from '@geekgeekrun/sqlite-plugin/src/enums'
import {
  JOB_SOURCE_TYPE_LABELS,
  formatJobSourceConfigToFormValue,
  formatJobSourceFormValueToConfig,
  type JobSourceFormItem
} from './job-source-model'

export type JobSourceConfigSnapshotItem = {
  type: 'recommend' | 'expect' | 'search'
  enabled: boolean
  children?: Array<{ type: 'search-kw'; enabled: boolean; keyword: string }>
}

export type StaticCombineConditionSnapshot = {
  city: string | null
  salary: number | null
  experience: number | null
  degree: number | null
  industry: number | null
  scale: number | null
}

export type AnyCombineFilterSnapshot = {
  cityList: string[]
  salaryList: number[]
  experienceList: number[]
  degreeList: number[]
  scaleList: number[]
  industryList: number[]
}

export type SearchConditionsSnapshot = {
  jobSourceList: JobSourceConfigSnapshotItem[]
  combineRecommendJobFilterType: number
  staticCombineRecommendJobFilterConditions: StaticCombineConditionSnapshot[]
  anyCombineRecommendJobFilter: AnyCombineFilterSnapshot
  isSkipEmptyConditionForCombineRecommendJobFilter: boolean
}

export type GeneratedSearchConditions = {
  jobSourceList: unknown[]
  staticCombineRecommendJobFilterConditions: unknown[]
  combineRecommendJobFilterType?: number
}

export type SearchConditionSummaryEntry = { label: string; value: string }

const STATIC_CONDITION_NUMBER_FIELDS = [
  'salary',
  'experience',
  'degree',
  'industry',
  'scale'
] as const

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function toPositiveNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

type JobSourceConfigInput = Parameters<typeof formatJobSourceConfigToFormValue>[0]

export function normalizeJobSourceConfigForSnapshot(input: unknown): JobSourceConfigSnapshotItem[] {
  const list = Array.isArray(input) ? (input as JobSourceConfigInput) : []
  return formatJobSourceConfigToFormValue(list).map((item) => {
    const next: JobSourceConfigSnapshotItem = {
      type: item.type,
      enabled: Boolean(item.enabled)
    }
    if (item.type === 'search') {
      const children = Array.isArray(item.children) ? item.children : []
      next.children = children
        .filter((child) => child && typeof child === 'object')
        .map((child) => ({
          type: 'search-kw' as const,
          enabled: Boolean(child.enabled),
          keyword: typeof child.keyword === 'string' ? child.keyword.trim() : ''
        }))
        .filter((child) => child.keyword !== '')
    }
    return next
  })
}

export function normalizeStaticConditionsForSnapshot(
  input: unknown
): StaticCombineConditionSnapshot[] {
  if (!Array.isArray(input)) return []
  const result: StaticCombineConditionSnapshot[] = []
  for (const row of input) {
    if (!isPlainObject(row)) continue
    const normalized: StaticCombineConditionSnapshot = {
      city: typeof row.city === 'string' && row.city.trim() ? row.city.trim() : null,
      salary: null,
      experience: null,
      degree: null,
      industry: null,
      scale: null
    }
    for (const field of STATIC_CONDITION_NUMBER_FIELDS) {
      normalized[field] = toPositiveNumberOrNull(row[field])
    }
    result.push(normalized)
  }
  return result
}

function normalizeAnyCombineFilterForSnapshot(input: unknown): AnyCombineFilterSnapshot {
  const source = isPlainObject(input) ? input : {}
  const cityList = Array.isArray(source.cityList)
    ? source.cityList
        .map((it) => (typeof it === 'string' ? it.trim() : String(it ?? '').trim()))
        .filter(Boolean)
    : []
  const listOfNumbers = (value: unknown): number[] => {
    if (!Array.isArray(value)) return []
    return value
      .map((it) => Number(it))
      .filter((it) => Number.isFinite(it) && it > 0)
  }
  return {
    cityList,
    salaryList: listOfNumbers(source.salaryList),
    experienceList: listOfNumbers(source.experienceList),
    degreeList: listOfNumbers(source.degreeList),
    scaleList: listOfNumbers(source.scaleList),
    industryList: listOfNumbers(source.industryList)
  }
}

/** 从表单（`__jobSourceList`）或配置（`jobSourceList`）提取规范化搜索条件快照。 */
export function pickSearchConditions(
  form: Record<string, unknown> | null | undefined
): SearchConditionsSnapshot {
  const source = isPlainObject(form) ? form : {}
  const rawJobSource = Array.isArray(source.__jobSourceList)
    ? formatJobSourceFormValueToConfig(source.__jobSourceList as JobSourceFormItem[])
    : Array.isArray(source.jobSourceList)
      ? source.jobSourceList
      : []
  const combineType = Number(source.combineRecommendJobFilterType)
  return {
    jobSourceList: normalizeJobSourceConfigForSnapshot(rawJobSource),
    combineRecommendJobFilterType:
      Number.isFinite(combineType) && combineType > 0
        ? combineType
        : CombineRecommendJobFilterType.ANY_COMBINE,
    staticCombineRecommendJobFilterConditions: normalizeStaticConditionsForSnapshot(
      source.staticCombineRecommendJobFilterConditions
    ),
    anyCombineRecommendJobFilter: normalizeAnyCombineFilterForSnapshot(
      source.anyCombineRecommendJobFilter
    ),
    isSkipEmptyConditionForCombineRecommendJobFilter:
      source.isSkipEmptyConditionForCombineRecommendJobFilter === true
  }
}

/** 把快照写回主配置页表单：只覆盖搜索条件字段。 */
export function applySearchConditions(
  form: Record<string, unknown>,
  snapshot: unknown
): void {
  if (!isPlainObject(snapshot)) return
  if (Array.isArray(snapshot.jobSourceList)) {
    form.__jobSourceList = formatJobSourceConfigToFormValue(
      snapshot.jobSourceList as JobSourceConfigInput
    )
  }
  const combineType = Number(snapshot.combineRecommendJobFilterType)
  if (Number.isFinite(combineType) && combineType > 0) {
    form.combineRecommendJobFilterType = combineType
  }
  if (Array.isArray(snapshot.staticCombineRecommendJobFilterConditions)) {
    form.staticCombineRecommendJobFilterConditions = normalizeStaticConditionsForSnapshot(
      snapshot.staticCombineRecommendJobFilterConditions
    )
  }
  if (isPlainObject(snapshot.anyCombineRecommendJobFilter)) {
    form.anyCombineRecommendJobFilter = normalizeAnyCombineFilterForSnapshot(
      snapshot.anyCombineRecommendJobFilter
    )
  }
  if (typeof snapshot.isSkipEmptyConditionForCombineRecommendJobFilter === 'boolean') {
    form.isSkipEmptyConditionForCombineRecommendJobFilter =
      snapshot.isSkipEmptyConditionForCombineRecommendJobFilter
  }
}

/** 应用 AI 生成结果到主配置页表单（替换来源与固定组合条件，遍历方式切为固定组合）。 */
export function applyGeneratedSearchConditions(
  form: Record<string, unknown>,
  result: GeneratedSearchConditions
): void {
  form.__jobSourceList = formatJobSourceConfigToFormValue(
    (Array.isArray(result.jobSourceList) ? result.jobSourceList : []) as JobSourceConfigInput
  )
  form.combineRecommendJobFilterType =
    Number(result.combineRecommendJobFilterType) || CombineRecommendJobFilterType.STATIC_COMBINE
  form.staticCombineRecommendJobFilterConditions = normalizeStaticConditionsForSnapshot(
    result.staticCombineRecommendJobFilterConditions
  )
}

/** 深键排序后的稳定 JSON，用于比较两份快照。 */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((it) => stableStringify(it)).join(',')}]`
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort()
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

export function isSameSearchConditions(a: unknown, b: unknown): boolean {
  const normalize = (value: unknown) =>
    pickSearchConditions(isPlainObject(value) ? value : {})
  return stableStringify(normalize(a)) === stableStringify(normalize(b))
}

/** 产品默认模板的搜索条件：仅启用「根据设置的求职期望推荐的职位」、固定组合、无条件。 */
export const DEFAULT_SEARCH_CONDITIONS_SNAPSHOT: SearchConditionsSnapshot = pickSearchConditions({
  __jobSourceList: formatJobSourceConfigToFormValue([{ type: 'expect', enabled: true }]),
  combineRecommendJobFilterType: CombineRecommendJobFilterType.STATIC_COMBINE,
  staticCombineRecommendJobFilterConditions: [],
  anyCombineRecommendJobFilter: {
    cityList: [],
    salaryList: [],
    experienceList: [],
    degreeList: [],
    scaleList: [],
    industryList: []
  },
  isSkipEmptyConditionForCombineRecommendJobFilter: false
})

export function hasSearchConditions(snapshot: unknown): boolean {
  return !isSameSearchConditions(snapshot, DEFAULT_SEARCH_CONDITIONS_SNAPSHOT)
}

const SALARY_NAME_MAP = new Map(
  jobFilterConditions.salaryList.map((it) => [Number(it.code), it.name])
)
const EXPERIENCE_NAME_MAP = new Map(
  jobFilterConditions.experienceList.map((it) => [Number(it.code), it.name])
)
const DEGREE_NAME_MAP = new Map(
  jobFilterConditions.degreeList.map((it) => [Number(it.code), it.name])
)
const SCALE_NAME_MAP = new Map(
  jobFilterConditions.scaleList.map((it) => [Number(it.code), it.name])
)
const INDUSTRY_NAME_MAP = new Map<number, string>(
  industryFilterExemption.flatMap((group) =>
    (group.subLevelModelList ?? []).map((it) => [Number(it.code), it.name] as [number, string])
  )
)

function codeName(map: Map<number, string>, code: number | null): string {
  if (code === null) return ''
  return map.get(code) ?? String(code)
}

function describeStaticCondition(row: StaticCombineConditionSnapshot): string {
  const parts: string[] = []
  if (row.city) parts.push(row.city)
  if (row.salary !== null) parts.push(`薪资：${codeName(SALARY_NAME_MAP, row.salary)}`)
  if (row.experience !== null) parts.push(`经验：${codeName(EXPERIENCE_NAME_MAP, row.experience)}`)
  if (row.degree !== null) parts.push(`学历：${codeName(DEGREE_NAME_MAP, row.degree)}`)
  if (row.industry !== null) parts.push(`行业：${codeName(INDUSTRY_NAME_MAP, row.industry)}`)
  if (row.scale !== null) parts.push(`规模：${codeName(SCALE_NAME_MAP, row.scale)}`)
  return parts.length ? parts.join(' / ') : '不额外限制'
}

function describeAnyCombineFilter(filter: AnyCombineFilterSnapshot): string {
  const segments: string[] = []
  if (filter.cityList.length) segments.push(`城市：${filter.cityList.join('、')}`)
  if (filter.salaryList.length) {
    segments.push(
      `薪资：${filter.salaryList.map((it) => codeName(SALARY_NAME_MAP, it)).join('、')}`
    )
  }
  if (filter.experienceList.length) {
    segments.push(
      `经验：${filter.experienceList.map((it) => codeName(EXPERIENCE_NAME_MAP, it)).join('、')}`
    )
  }
  if (filter.degreeList.length) {
    segments.push(
      `学历：${filter.degreeList.map((it) => codeName(DEGREE_NAME_MAP, it)).join('、')}`
    )
  }
  if (filter.scaleList.length) {
    segments.push(
      `规模：${filter.scaleList.map((it) => codeName(SCALE_NAME_MAP, it)).join('、')}`
    )
  }
  if (filter.industryList.length) {
    segments.push(
      `行业：${filter.industryList.map((it) => codeName(INDUSTRY_NAME_MAP, it)).join('、')}`
    )
  }
  return segments.length ? segments.join('；') : '无'
}

/** 历史/收藏抽屉里的搜索条件摘要。 */
export function describeSearchConditionsSnapshot(
  content: unknown
): SearchConditionSummaryEntry[] {
  const snapshot = pickSearchConditions(isPlainObject(content) ? content : {})
  const sourceForm = formatJobSourceConfigToFormValue(snapshot.jobSourceList as JobSourceConfigInput)
  const enabledSources = sourceForm.filter((it) => it.enabled).map((it) => {
    if (it.type !== 'search') return JOB_SOURCE_TYPE_LABELS[it.type]
    const keywords = (it.children ?? [])
      .filter((child) => child.enabled && child.keyword?.trim())
      .map((child) => child.keyword.trim())
    return `${JOB_SOURCE_TYPE_LABELS[it.type]}（关键词：${keywords.join('、') || '无'}）`
  })
  const entries: SearchConditionSummaryEntry[] = [
    {
      label: '职位来源',
      value: enabledSources.length ? enabledSources.join('；') : '无启用来源'
    },
    {
      label: '遍历方式',
      value:
        snapshot.combineRecommendJobFilterType === CombineRecommendJobFilterType.STATIC_COMBINE
          ? '固定组合条件'
          : '自由组合条件'
    }
  ]
  if (snapshot.combineRecommendJobFilterType === CombineRecommendJobFilterType.STATIC_COMBINE) {
    entries.push({
      label: '固定组合条件',
      value: snapshot.staticCombineRecommendJobFilterConditions.length
        ? snapshot.staticCombineRecommendJobFilterConditions
            .map(describeStaticCondition)
            .join('；')
        : '不额外限制'
    })
  } else {
    entries.push({
      label: '自由组合条件',
      value: describeAnyCombineFilter(snapshot.anyCombineRecommendJobFilter)
    })
    if (snapshot.isSkipEmptyConditionForCombineRecommendJobFilter) {
      entries.push({ label: '跳过初始空条件', value: '是' })
    }
  }
  return entries
}
