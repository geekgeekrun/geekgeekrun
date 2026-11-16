/**
 * BOSS 直聘文案解析 —— 公司规模与薪资。
 *
 * **单一事实来源。** 此前 `sqlite-plugin/src/utils/parser.ts` 与
 * `daemon/src/utils/parser.ts` 各存一份（逻辑相同，仅类型注解有差异），
 * 两边都有活消费方。薪资/规模的解析规则改一处忘另一处，表现为
 * 「列表页显示的值与入库的值对不上」——这种偏差极难归因。
 *
 * 放在 `@geekgeekrun/utils` 是因为 sqlite-plugin 与 daemon 都依赖它，
 * 而它们之间**没有**运行期依赖（daemon 只在注释里提到 sqlite-plugin），
 * 让任一方去 re-export 另一方都会引入新的构建顺序耦合。
 *
 * 原两处保留为薄 re-export，既有导入路径全部不变。
 */

/**
 * 页面薪酬文案的计时方式。数值与 `sqlite-plugin/src/enums.ts`、
 * `daemon/src/enums.ts` 的 `SalaryType` 保持一致；本模块不能反向依赖它们
 * （utils 是两个包的下层依赖）。
 */
const SALARY_TYPE = Object.freeze({
  MONTH_K: 1,
  MONTH_YUAN: 2,
  WEEK_YUAN: 3,
  DAY_YUAN: 4,
  HOUR_YUAN: 5
})

const YUAN_UNIT_TO_TYPE = Object.freeze({
  月: SALARY_TYPE.MONTH_YUAN,
  周: SALARY_TYPE.WEEK_YUAN,
  天: SALARY_TYPE.DAY_YUAN,
  时: SALARY_TYPE.HOUR_YUAN,
  小时: SALARY_TYPE.HOUR_YUAN
})

const SALARY_TYPE_TO_YUAN_UNIT = Object.freeze({
  [SALARY_TYPE.MONTH_YUAN]: '元/月',
  [SALARY_TYPE.WEEK_YUAN]: '元/周',
  [SALARY_TYPE.DAY_YUAN]: '元/天',
  [SALARY_TYPE.HOUR_YUAN]: '元/时'
})

/**
 * 「100-499人」→ [100, 499]；「10000人以上」→ [10000, null]；无法识别 → [null, null]
 */
export const parseCompanyScale = (str) => {
  if (!str) {
    return [null, null]
  }

  const betweenRangeMatchResult = str.match(/(\d+)-(\d+)人/)
  if (betweenRangeMatchResult) {
    const arr = [...betweenRangeMatchResult]
    arr.shift()
    return arr.map(Number)
  }

  const gtRangeMatchResult = str.match(/(\d+)人以上/)
  if (gtRangeMatchResult) {
    const arr = [...gtRangeMatchResult]
    arr.shift()
    return [Number(arr[0]), null]
  }

  return [null, null]
}

/** parseCompanyScale 的逆向：把区间还原成展示文案 */
export function formatCompanyScale(low, high) {
  if (low === null && high === null) {
    return ''
  }
  if (low === null && high !== null) {
    return `${high}人以下`
  }
  if (low !== null && high === null) {
    return `${low}人以上`
  }
  return `${low}-${high}人`
}

const NUMBER = '([0-9]+(?:\\.[0-9]+)?)'
const RANGE_SEP = '\\s*[-~—–至]\\s*'
const YUAN_UNIT = '(小时|时|天|周|月)'
const YUAN_SLASH = '\\s*元\\s*[\\/／]\\s*'

const YUAN_ABOVE_RE = new RegExp(`${NUMBER}\\s*元\\s*[\\/／]\\s*${YUAN_UNIT}\\s*以上`)
const YUAN_BELOW_RE = new RegExp(`${NUMBER}\\s*元\\s*[\\/／]\\s*${YUAN_UNIT}\\s*以下`)
const YUAN_RANGE_RE = new RegExp(`${NUMBER}${RANGE_SEP}${NUMBER}${YUAN_SLASH}${YUAN_UNIT}`)
const YUAN_SINGLE_RE = new RegExp(`${NUMBER}${YUAN_SLASH}${YUAN_UNIT}`)

const K_ABOVE_RE = new RegExp(`${NUMBER}\\s*[kK]\\s*以上`)
const K_BELOW_RE = new RegExp(`${NUMBER}\\s*[kK]\\s*以下`)
const K_RANGE_RE = new RegExp(`${NUMBER}\\s*[kK]?${RANGE_SEP}${NUMBER}\\s*[kK]`, 'i')
const K_SINGLE_RE = new RegExp(`${NUMBER}\\s*[kK]`, 'i')
const MONTH_COUNT_RE = new RegExp(`${NUMBER}\\s*薪`)

function toNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function yuanType(unit) {
  return YUAN_UNIT_TO_TYPE[unit] ?? null
}

function matchYuanSalary(text) {
  let matched = text.match(YUAN_ABOVE_RE)
  if (matched) {
    return {
      low: toNumber(matched[1]),
      high: null,
      type: yuanType(matched[2])
    }
  }

  matched = text.match(YUAN_BELOW_RE)
  if (matched) {
    return {
      low: null,
      high: toNumber(matched[1]),
      type: yuanType(matched[2])
    }
  }

  matched = text.match(YUAN_RANGE_RE)
  if (matched) {
    return {
      low: toNumber(matched[1]),
      high: toNumber(matched[2]),
      type: yuanType(matched[3])
    }
  }

  matched = text.match(YUAN_SINGLE_RE)
  if (matched) {
    const value = toNumber(matched[1])
    return {
      low: value,
      high: value,
      type: yuanType(matched[2])
    }
  }

  return null
}

function matchKSalary(text) {
  let matched = text.match(K_ABOVE_RE)
  if (matched) {
    return {
      low: toNumber(matched[1]),
      high: null,
      type: SALARY_TYPE.MONTH_K
    }
  }

  matched = text.match(K_BELOW_RE)
  if (matched) {
    return {
      low: null,
      high: toNumber(matched[1]),
      type: SALARY_TYPE.MONTH_K
    }
  }

  matched = text.match(K_RANGE_RE)
  if (matched) {
    return {
      low: toNumber(matched[1]),
      high: toNumber(matched[2]),
      type: SALARY_TYPE.MONTH_K
    }
  }

  matched = text.match(K_SINGLE_RE)
  if (matched) {
    const value = toNumber(matched[1])
    return {
      low: value,
      high: value,
      type: SALARY_TYPE.MONTH_K
    }
  }

  return null
}

/**
 * 页面薪酬文案 → `{ low, high, month, type }`。
 *
 * 支持五类：
 * - 类型 1：`15-20K`、`15-20K·14薪`、`15K-20K`；
 * - 类型 2-5：`10000-15000元/月`、`1000-1200元/周`、`1000-1200元/天`、
 *   `100-500元/时`（`元/小时` 等价）；
 * - 单值：`200元/天` → `low=high=200`；
 * - 单边开放：`100元/时以上` → `high=null`，`100元/时以下` → `low=null`；
 * - `·N薪` 只在 K/月（或类型未知的裸 `15薪`）时解析。
 *
 * 无法归入五类的文案（`面议`、`1-2万` 等）返回 `type: null`，**不猜测**。
 */
export const parseSalary = (str) => {
  const result = {
    high: null,
    low: null,
    month: null,
    type: null
  }
  if (!str) {
    return result
  }

  const text = String(str).trim()
  if (!text) {
    return result
  }

  const yuan = matchYuanSalary(text)
  if (yuan) {
    Object.assign(result, yuan)
  } else {
    const k = matchKSalary(text)
    if (k) {
      Object.assign(result, k)
    }
  }

  // 元/周、元/天、元/时没有「发薪月数」概念；只在 K/月或类型未知时解析。
  if (result.type === SALARY_TYPE.MONTH_K || result.type === null) {
    const month = text.match(MONTH_COUNT_RE)
    if (month) {
      result.month = toNumber(month[1])
    }
  }

  return result
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * 职位薪资的回显文案。
 *
 * 类型 1/历史空类型（有数值）按 K；类型 2-5 按「元/月|周|天|时」；
 * 无法解析时回退页面原文 `salaryDesc`。单边开放输出「以上/以下」。
 */
export function formatJobSalary({
  salaryType,
  salaryLow,
  salaryHigh,
  salaryMonth,
  salaryDesc
} = {}) {
  const low = toFiniteNumber(salaryLow)
  const high = toFiniteNumber(salaryHigh)
  const type = toFiniteNumber(salaryType)
  const fallback = typeof salaryDesc === 'string' ? salaryDesc.trim() : ''

  if (type === SALARY_TYPE.MONTH_K || (type === null && (low !== null || high !== null))) {
    if (low !== null && high !== null) {
      const base = `${low}-${high}K`
      return salaryMonth ? `${base}·${salaryMonth}薪` : base
    }
    if (low !== null) return `${low}K以上`
    if (high !== null) return `${high}K以下`
    return fallback
  }

  const unit = SALARY_TYPE_TO_YUAN_UNIT[type]
  if (unit) {
    if (low !== null && high !== null) return `${low}-${high}${unit}`
    if (low !== null) return `${low}${unit}以上`
    if (high !== null) return `${high}${unit}以下`
    return fallback
  }

  return fallback
}
