/**
 * 启动前置状态的摘要。
 *
 * 只回答「Agent 开始求职前要判断什么」：用户协议是否已同意、筛选条件是否已配置。
 * 这里刻意**不返回配置全文**，也不接受凭据类数据——`storage/` 与 `resumes.json`
 * 不进入任何字段；返回的城市/经验/薪资/正则/公司名单属于筛选条件本身，不是凭据。
 *
 * 口径与配置页一致：任意一项筛选条件非空即视为「已配置」；全部为空视为未配置，
 * 此时本地匹配不会额外限制职位（`filter-evaluator.mjs` 对空条件不做判定）。
 */

/** 类型 1（月薪 K 或年包万元）用这两项；其余计薪方式各有自己的区间字段。 */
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

/** 除类型 1 之外的计薪方式区间——用于判断「是否有其它计薪方式的筛选」。 */
const OTHER_SALARY_TYPE_KEYS = [
  'expectSalaryMonthYuanLow',
  'expectSalaryMonthYuanHigh',
  'expectSalaryWeekYuanLow',
  'expectSalaryWeekYuanHigh',
  'expectSalaryDayYuanLow',
  'expectSalaryDayYuanHigh',
  'expectSalaryHourYuanLow',
  'expectSalaryHourYuanHigh'
] as const

/** 1=月薪 K、2=元/月、3=元/周、4=元/天、5=元/时。与配置页的计薪方式选项一致。 */
const SALARY_TYPE_VALUES = new Set([1, 2, 3, 4, 5])

export interface StartupSalarySummary {
  configured: boolean
  types: number[]
  /** 类型 1 的计算方式：1=月薪（K/月）、2=年包（万元/年）。 */
  calculateWay: number
  /** 与 `calculateWay` 对应的单位；只对类型 1 有意义。 */
  unit: string
  low: number | null
  high: number | null
  /** 是否设置了类型 2-5（元/月、元/周、元/天、元/时）的区间。 */
  otherTypeRange: boolean
}

export interface StartupFiltersSummary {
  configured: boolean
  /** 运行期的匹配方式：`ai` = 大模型逐条判定；`regex` = 本地正则/字符串规则。 */
  matchType: 'regex' | 'ai'
  cities: string[]
  experience: string[]
  salary: StartupSalarySummary
  jobNameRegex: string
  jobTypeRegex: string
  jobDescRegex: string
  promptConfigured: boolean
  blockCompanyRegex: string
  expectedCompanies: string[]
  combineFilterConfigured: boolean
}

export interface StartupState {
  agreementAccepted: boolean
  /** 是否存在可用的 `llm.json` 配置；AI 匹配和 Prompt→正则都依赖它。 */
  llmConfigured: boolean
  filters: StartupFiltersSummary
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

function asPositiveNumber(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function asSalaryTypes(value: unknown): number[] {
  if (!Array.isArray(value)) return [1]
  const types = value
    .map((item) => Number(item))
    .filter((item) => Number.isInteger(item) && SALARY_TYPE_VALUES.has(item))
  // 配置页缺省按「全职（月薪）」处理；这里保持同一默认值
  return types.length ? [...new Set(types)] : [1]
}

function hasAnyCombineCondition(value: unknown): boolean {
  const any = asRecord(value)
  return Object.values(any).some((item) => Array.isArray(item) && item.length > 0)
}

export function summarizeStartupState(input: {
  agreementAccepted: boolean
  bossConfig: unknown
  llmConfigured?: boolean
}): StartupState {
  const config = asRecord(input.bossConfig)
  const matchType: 'regex' | 'ai' =
    config.jobFilterMatchType === 'ai' ? 'ai' : 'regex'

  const cities = asStringList(config.expectCityList)
  const experience = asStringList(config.expectWorkExpList)
  const expectedCompanies = asStringList(config.expectCompanies)

  const salaryTypes = asSalaryTypes(config.expectSalaryTypeList)
  const calculateWay = Number(config.expectSalaryCalculateWay) === 2 ? 2 : 1
  const salaryLow = asPositiveNumber(config.expectSalaryLow)
  const salaryHigh = asPositiveNumber(config.expectSalaryHigh)
  const otherTypeRange = OTHER_SALARY_TYPE_KEYS.some(
    (key) => asPositiveNumber(config[key]) !== null
  )
  // 类型 1 用 expectSalaryLow/High，其余类型有各自的区间字段——任一存在即已配置
  const salaryConfigured =
    SALARY_RANGE_KEYS.some((key) => asPositiveNumber(config[key]) !== null)

  const jobNameRegex = asString(config.expectJobNameRegExpStr)
  const jobTypeRegex = asString(config.expectJobTypeRegExpStr)
  const jobDescRegex = asString(config.expectJobDescRegExpStr)
  const promptConfigured = asString(config.jobFilterLlmPrompt) !== ''
  const blockCompanyRegex = asString(config.blockCompanyNameRegExpStr)

  const combineFilterConfigured =
    hasAnyCombineCondition(config.anyCombineRecommendJobFilter) ||
    (Array.isArray(config.staticCombineRecommendJobFilterConditions) &&
      config.staticCombineRecommendJobFilterConditions.length > 0)

  const configured =
    cities.length > 0 ||
    experience.length > 0 ||
    salaryConfigured ||
    jobNameRegex !== '' ||
    jobTypeRegex !== '' ||
    jobDescRegex !== '' ||
    promptConfigured ||
    blockCompanyRegex !== '' ||
    expectedCompanies.length > 0 ||
    combineFilterConfigured

  return {
    agreementAccepted: input.agreementAccepted,
    llmConfigured: input.llmConfigured === true,
    filters: {
      configured,
      matchType,
      cities,
      experience,
      salary: {
        configured: salaryConfigured,
        types: salaryTypes,
        calculateWay,
        unit: calculateWay === 2 ? '万元/年' : 'K/月',
        low: salaryLow,
        high: salaryHigh,
        otherTypeRange
      },
      jobNameRegex,
      jobTypeRegex,
      jobDescRegex,
      promptConfigured,
      blockCompanyRegex,
      expectedCompanies,
      combineFilterConfigured
    }
  }
}
