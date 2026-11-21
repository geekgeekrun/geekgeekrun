import {
  ACTIVE_TIME_RANGE_LABELS,
  RULE_FIELD_UNAVAILABLE_REASONS
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import {
  getNotSuitScopeOption,
  getNotSuitStrategyOption,
  isMarkStrategy,
  normalizeNotSuitConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'

export const RULE_PREVIEW_LABELS: Record<string, string> = {
  expectCompanies: '期望投递公司',
  blockCompanyNameRegExpStr: '不希望投递公司正则',
  expectCityList: '工作地',
  expectSalaryTypeList: '计薪方式',
  expectSalaryLow: '全职工作薪资下限',
  expectSalaryHigh: '全职工作薪资上限',
  expectSalaryCalculateWay: '全职工作薪资计算方式',
  expectSalaryMonthYuanLow: '兼职工作元/月薪资下限',
  expectSalaryMonthYuanHigh: '兼职工作元/月薪资上限',
  expectSalaryWeekYuanLow: '兼职工作元/周薪资下限',
  expectSalaryWeekYuanHigh: '兼职工作元/周薪资上限',
  expectSalaryDayYuanLow: '兼职/实习工作元/天薪资下限',
  expectSalaryDayYuanHigh: '兼职/实习工作元/天薪资上限',
  expectSalaryHourYuanLow: '兼职工作元/时薪资下限',
  expectSalaryHourYuanHigh: '兼职工作元/时薪资上限',
  expectWorkExpList: '工作经验',
  jobDetailRegExpMatchLogic: '职位详情正则匹配逻辑',
  expectJobNameRegExpStr: '职位名称正则',
  expectJobTypeRegExpStr: '职位类型正则',
  expectJobDescRegExpStr: '职位描述正则',
  markAsNotActiveSelectedTimeRange: '不活跃时间'
}

export const RULE_PREVIEW_NOT_APPLICABLE = '不适用'

const EMPTY_CELL = RULE_PREVIEW_NOT_APPLICABLE

/** 预览表的固定展示顺序：薪资计算方式排在下限/上限之前，便于合并展示。 */
export const RULE_PREVIEW_ORDER = [
  'expectCompanies',
  'blockCompanyNameRegExpStr',
  'expectCityList',
  'expectSalaryTypeList',
  'expectSalaryCalculateWay',
  'expectSalaryLow',
  'expectSalaryHigh',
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
  'markAsNotActiveSelectedTimeRange'
]

/** 处理方式/标注范围两列需要纵向合并的字段组。 */
export const RULE_PREVIEW_GROUP_KEYS: Record<string, string> = {
  expectSalaryTypeList: 'salary',
  expectSalaryCalculateWay: 'salary',
  expectSalaryLow: 'salary',
  expectSalaryHigh: 'salary',
  expectSalaryMonthYuanLow: 'salary',
  expectSalaryMonthYuanHigh: 'salary',
  expectSalaryWeekYuanLow: 'salary',
  expectSalaryWeekYuanHigh: 'salary',
  expectSalaryDayYuanLow: 'salary',
  expectSalaryDayYuanHigh: 'salary',
  expectSalaryHourYuanLow: 'salary',
  expectSalaryHourYuanHigh: 'salary',
  jobDetailRegExpMatchLogic: 'job',
  expectJobNameRegExpStr: 'job',
  expectJobTypeRegExpStr: 'job',
  expectJobDescRegExpStr: 'job'
}

/**
 * 生成处理方式/标注范围两列每一行的 rowspan：
 * 组内第一行返回组大小，其余返回 0（被合并掉）；非分组字段返回 1。
 */
export function computeRulePreviewRowSpans(entries: Array<{ key: string }>): number[] {
  const spans = entries.map(() => 1)
  let index = 0
  while (index < entries.length) {
    const group = RULE_PREVIEW_GROUP_KEYS[entries[index].key]
    if (!group) {
      index += 1
      continue
    }
    let end = index + 1
    while (end < entries.length && RULE_PREVIEW_GROUP_KEYS[entries[end].key] === group) end += 1
    spans[index] = end - index
    for (let i = index + 1; i < end; i += 1) spans[i] = 0
    index = end
  }
  return spans
}

/** 薪资单位随计算方式变：月薪是 K，年包是万元。 */
function resolveSalaryUnit(fields: Record<string, unknown>): string {
  return Number(fields.expectSalaryCalculateWay) === 2 ? '万' : 'K'
}

const SALARY_TYPE_LABELS: Record<number, string> = {
  1: '月薪 K',
  2: '元/月',
  3: '元/周',
  4: '元/天',
  5: '元/时'
}

const SALARY_RANGE_KEYS = [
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
] as const

/** 每个薪资字段属于哪种计薪方式：未勾选的方式不进入预览表。 */
const SALARY_KEY_TYPE: Record<string, number> = {
  expectSalaryCalculateWay: 1,
  expectSalaryLow: 1,
  expectSalaryHigh: 1,
  expectSalaryMonthYuanLow: 2,
  expectSalaryMonthYuanHigh: 2,
  expectSalaryWeekYuanLow: 3,
  expectSalaryWeekYuanHigh: 3,
  expectSalaryDayYuanLow: 4,
  expectSalaryDayYuanHigh: 4,
  expectSalaryHourYuanLow: 5,
  expectSalaryHourYuanHigh: 5
}

/** 缺省与配置页一致：没给计薪方式时按「全职（月薪）」处理。 */
function selectedSalaryTypes(fields: Record<string, unknown>): Set<number> {
  if (!Array.isArray(fields.expectSalaryTypeList)) return new Set([1])
  return new Set(
    fields.expectSalaryTypeList
      .map((it) => Number(it))
      .filter((it) => Number.isFinite(it))
  )
}

function hasSalaryRange(fields: Record<string, unknown>): boolean {
  return SALARY_RANGE_KEYS.some((key) => Number(fields[key]) > 0)
}

function isSalaryHandlingApplicable(fields: Record<string, unknown>): boolean {
  const allowed = Array.isArray(fields.expectSalaryTypeList)
    ? fields.expectSalaryTypeList
    : [1]
  return allowed.length < 5 || hasSalaryRange(fields)
}

function hasText(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0
}

function hasList(value: unknown) {
  return Array.isArray(value) && value.length > 0
}

/**
 * 只有对应筛选条件被设置时，处理方式/标注范围才有意义。
 * 与配置页一致：条件为空时，对应的“不合适职位处理方式”选项不会出现。
 */
function isHandlingApplicable(key: string, fields: Record<string, unknown>) {
  switch (key) {
    case 'blockCompanyNameRegExpStr':
      return hasText(fields.blockCompanyNameRegExpStr)
    case 'expectCityList':
      return hasList(fields.expectCityList)
    case 'expectSalaryTypeList':
    case 'expectSalaryCalculateWay':
    case 'expectSalaryLow':
    case 'expectSalaryHigh':
    case 'expectSalaryMonthYuanLow':
    case 'expectSalaryMonthYuanHigh':
    case 'expectSalaryWeekYuanLow':
    case 'expectSalaryWeekYuanHigh':
    case 'expectSalaryDayYuanLow':
    case 'expectSalaryDayYuanHigh':
    case 'expectSalaryHourYuanLow':
    case 'expectSalaryHourYuanHigh':
      return isSalaryHandlingApplicable(fields)
    case 'expectWorkExpList':
      return hasList(fields.expectWorkExpList)
    case 'jobDetailRegExpMatchLogic':
    case 'expectJobNameRegExpStr':
    case 'expectJobTypeRegExpStr':
    case 'expectJobDescRegExpStr':
      return (
        hasText(fields.expectJobNameRegExpStr) ||
        hasText(fields.expectJobTypeRegExpStr) ||
        hasText(fields.expectJobDescRegExpStr)
      )
    case 'markAsNotActiveSelectedTimeRange':
      return Number(fields.markAsNotActiveSelectedTimeRange) > 0
    default:
      return false
  }
}

function strategyText(config: Record<string, number>, key: string) {
  return getNotSuitStrategyOption(config[key])?.shortName ?? EMPTY_CELL
}

function scopeText(strategyValue: number, scopeValue: number) {
  if (!isMarkStrategy(strategyValue)) return EMPTY_CELL
  return getNotSuitScopeOption(scopeValue)?.shortName ?? EMPTY_CELL
}

/** 每个筛选字段属于哪一类“不合适处理”；不适用的字段显示占位符。 */
function resolveHandling(key: string, config: Record<string, number>) {
  switch (key) {
    case 'blockCompanyNameRegExpStr':
      return strategyText(config, 'blockCompanyNameRegMatchStrategy')
    case 'expectCityList':
      return strategyText(config, 'expectCityNotMatchStrategy')
    case 'expectSalaryTypeList':
    case 'expectSalaryCalculateWay':
    case 'expectSalaryLow':
    case 'expectSalaryHigh':
    case 'expectSalaryMonthYuanLow':
    case 'expectSalaryMonthYuanHigh':
    case 'expectSalaryWeekYuanLow':
    case 'expectSalaryWeekYuanHigh':
    case 'expectSalaryDayYuanLow':
    case 'expectSalaryDayYuanHigh':
    case 'expectSalaryHourYuanLow':
    case 'expectSalaryHourYuanHigh':
      return strategyText(config, 'expectSalaryNotMatchStrategy')
    case 'expectWorkExpList':
      return strategyText(config, 'expectWorkExpNotMatchStrategy')
    case 'jobDetailRegExpMatchLogic':
    case 'expectJobNameRegExpStr':
    case 'expectJobTypeRegExpStr':
    case 'expectJobDescRegExpStr':
      return strategyText(config, 'jobNotMatchStrategy')
    case 'markAsNotActiveSelectedTimeRange':
      return strategyText(config, 'jobNotActiveStrategy')
    default:
      return EMPTY_CELL
  }
}

function resolveScope(key: string, config: Record<string, number>) {
  switch (key) {
    case 'expectCityList':
      return scopeText(
        config.expectCityNotMatchStrategy,
        config.strategyScopeOptionWhenMarkJobCityNotMatch
      )
    case 'expectSalaryTypeList':
    case 'expectSalaryCalculateWay':
    case 'expectSalaryLow':
    case 'expectSalaryHigh':
    case 'expectSalaryMonthYuanLow':
    case 'expectSalaryMonthYuanHigh':
    case 'expectSalaryWeekYuanLow':
    case 'expectSalaryWeekYuanHigh':
    case 'expectSalaryDayYuanLow':
    case 'expectSalaryDayYuanHigh':
    case 'expectSalaryHourYuanLow':
    case 'expectSalaryHourYuanHigh':
      return scopeText(
        config.expectSalaryNotMatchStrategy,
        config.strategyScopeOptionWhenMarkSalaryNotMatch
      )
    case 'expectWorkExpList':
      return scopeText(
        config.expectWorkExpNotMatchStrategy,
        config.strategyScopeOptionWhenMarkJobWorkExpNotMatch
      )
    default:
      return EMPTY_CELL
  }
}

export function describeGeneratedRuleFields(
  fields: Record<string, unknown>,
  notSuitConfig: Record<string, unknown> = {}
) {
  const salaryUnit = resolveSalaryUnit(fields)
  const config = normalizeNotSuitConfig(notSuitConfig)
  const orderIndex = (key: string) => {
    const index = RULE_PREVIEW_ORDER.indexOf(key)
    return index === -1 ? RULE_PREVIEW_ORDER.length : index
  }
  const salaryTypeSet = selectedSalaryTypes(fields)
  const entries = Object.entries(fields)
    .filter(([key]) => {
      const type = SALARY_KEY_TYPE[key]
      return type === undefined || salaryTypeSet.has(type)
    })
    .sort(([a], [b]) => orderIndex(a) - orderIndex(b))
  return entries.map(([key, value]) => {
    let display: string
    let unavailable = false
    const unavailableReason = RULE_FIELD_UNAVAILABLE_REASONS[key]
    if (value === null || value === undefined || value === '') {
      unavailable = Boolean(unavailableReason)
      display = unavailableReason ?? '未设置'
    } else if (Array.isArray(value)) {
      if (value.length) {
        display =
          key === 'expectSalaryTypeList'
            ? value.map((it) => SALARY_TYPE_LABELS[Number(it)] ?? String(it)).join('、')
            : value.join('、')
      } else {
        unavailable = Boolean(unavailableReason)
        display = unavailableReason ?? '未设置'
      }
    } else if (key === 'expectSalaryCalculateWay') {
      display = Number(value) === 2 ? '年包' : '月薪'
    } else if (key === 'expectSalaryLow' || key === 'expectSalaryHigh') {
      display = `${value}${salaryUnit}`
    } else if (key === 'jobDetailRegExpMatchLogic') {
      display = Number(value) === 2 ? '任一匹配' : '全部匹配'
    } else if (key === 'markAsNotActiveSelectedTimeRange') {
      display = ACTIVE_TIME_RANGE_LABELS[Number(value)] ?? String(value)
    } else {
      display = String(value)
    }
    const applicable = isHandlingApplicable(key, fields)
    return {
      key,
      label: RULE_PREVIEW_LABELS[key] ?? key,
      value: display,
      unavailable,
      handling: applicable ? resolveHandling(key, config) : EMPTY_CELL,
      scope: applicable ? resolveScope(key, config) : EMPTY_CELL
    }
  })
}
