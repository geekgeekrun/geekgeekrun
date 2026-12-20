import { hasIntersection } from '@geekgeekrun/utils/number.mjs'
import { SalaryCalculateWay, SalaryType } from '@geekgeekrun/sqlite-plugin/dist/enums.js'

/**
 * 薪资范围匹配。
 *
 * 语义是**区间有交集即匹配**，边界闭合：岗位开的区间与用户期望的区间只要碰到一起
 * （哪怕只在端点上相等）就算合适。空的那一侧代表「不设限」。
 *
 * 本模块是把 `index.mjs` 里的这段判断原样提取出来，**行为不变**，目的是让它可测——
 * 它此前整个长在 3600 行的 BOSS 主脚本里，而那个文件在 coverage 排除项里。
 *
 * 提取时特意保留了一处看着像 bug、其实不能改的地方：**0 视为「不设限」**。
 * 原实现是 `parseFloat(x) || null`，`0 || null` 得到 `null`。看上去该用 `?? null`
 * 才「正确」，但那会让留空的那一侧变成 `NaN`（`parseFloat(null)` 的结果，而 `??`
 * 只认 null/undefined）——`任何数 <= NaN` 恒为 false，于是**只要有一侧留空，
 * 所有岗位都会被判为薪资不合适**。那不只是少投几个：不合适会按
 * `expectSalaryNotMatchStrategy` 处置，若该策略是「在 BOSS 上标记不合适」，
 * 后果是把每一个看过的岗位都在站上标成不合适。
 * 所以这里显式地写成「0 与空都按不设限处理」，并由
 * `hasIntersection` 对 NaN 直接抛错来防住将来有人把 `||` 改成 `??`。
 */

/**
 * 现实里很少出现的量级：Prompt 生成向导拿它作输入上限，Prompt→正则拿它提示单位写错。
 * 两处共用一份，避免「向导放行、生成器报警」这种阈值漂移。
 */
export const SALARY_MAGNITUDE_LIMITS = Object.freeze({
  month: 300,
  annual: 200,
  monthYuan: 200000,
  weekYuan: 100000,
  dayYuan: 100000,
  hourYuan: 10000
})

export const ALL_SALARY_TYPES = Object.freeze([
  SalaryType.MONTH_K,
  SalaryType.MONTH_YUAN,
  SalaryType.WEEK_YUAN,
  SalaryType.DAY_YUAN,
  SalaryType.HOUR_YUAN
])

/** 旧配置/缺省配置只允许月薪 K——与本次变更前的行为一致。 */
export const DEFAULT_ALLOWED_SALARY_TYPES = Object.freeze([SalaryType.MONTH_K])

/**
 * 归一化配置里的计薪方式白名单。
 *
 * - `undefined`/`null`/非数组 → 默认 `[1]`（旧配置兼容）；
 * - 合法数组 → 只保留 1-5 的整数、去重、升序；
 * - 显式 `[]` → 返回空数组。调用方应把空数组视为无效配置，而不是「默认全选」。
 */
export function normalizeAllowedSalaryTypes(value) {
  if (!Array.isArray(value)) {
    return [...DEFAULT_ALLOWED_SALARY_TYPES]
  }
  const set = new Set()
  for (const item of value) {
    const type = Number(item)
    if (Number.isInteger(type) && type >= SalaryType.MONTH_K && type <= SalaryType.HOUR_YUAN) {
      set.add(type)
    }
  }
  return [...set].sort((a, b) => a - b)
}

/** 职位类型是否在用户勾选的白名单内。类型未知一律不通过。 */
export function isSalaryTypeAllowed(type, allowedTypes) {
  if (!Number.isInteger(type)) return false
  return normalizeAllowedSalaryTypes(allowedTypes).includes(type)
}

/**
 * 解析结果里的 `type` 优先；历史行没有 `type` 但有数值时按类型 1（K/月）处理。
 * 类型为空且无数值的异常行返回 `null`，不猜测。
 */
export function resolveJobSalaryType(jobSalary) {
  const rawType = Number(jobSalary?.type)
  if (Number.isInteger(rawType) && rawType >= SalaryType.MONTH_K && rawType <= SalaryType.HOUR_YUAN) {
    return rawType
  }
  if (jobSalary?.type !== null && jobSalary?.type !== undefined) {
    return null
  }
  const hasLow = typeof jobSalary?.low === 'number'
  const hasHigh = typeof jobSalary?.high === 'number'
  if (hasLow || hasHigh) return SalaryType.MONTH_K
  return null
}

/**
 * 把 `boss.json` 里的扁平薪资字段整理成「按类型取区间」的映射。
 *
 * 类型 1 继续用 `expectSalaryLow/High` + `expectSalaryCalculateWay`；
 * 类型 2-5 各自用 `expectSalary<Month|Week|Day|Hour>YuanLow/High`。
 */
export function buildSalaryTypeRanges(source = {}) {
  return {
    [SalaryType.MONTH_K]: {
      low: source.expectSalaryLow,
      high: source.expectSalaryHigh,
      calculateWay: source.expectSalaryCalculateWay
    },
    [SalaryType.MONTH_YUAN]: {
      low: source.expectSalaryMonthYuanLow,
      high: source.expectSalaryMonthYuanHigh
    },
    [SalaryType.WEEK_YUAN]: {
      low: source.expectSalaryWeekYuanLow,
      high: source.expectSalaryWeekYuanHigh
    },
    [SalaryType.DAY_YUAN]: {
      low: source.expectSalaryDayYuanLow,
      high: source.expectSalaryDayYuanHigh
    },
    [SalaryType.HOUR_YUAN]: {
      low: source.expectSalaryHourYuanLow,
      high: source.expectSalaryHourYuanHigh
    }
  }
}

export function getSalaryTypeRange(type, source = {}, typeRanges) {
  const ranges = typeRanges ?? buildSalaryTypeRanges(source)
  return ranges?.[type] ?? { low: null, high: null }
}

/**
 * 是否至少有一个「已勾选类型」配置了薪资区间。
 *
 * 这个口径只回答「用户有没有填薪资范围」，**不回答**「计薪方式白名单有没有限制」。
 * 城市预筛用它判断薪资维度是否启用；类型门槛是另一条独立规则，不能把默认的
 * `[1]` 白名单误当成「用户配置了薪资范围」。
 */
export function isAnySalaryRangeConfigured({
  allowedTypes,
  typeRanges,
  ...source
} = {}) {
  const allowed = normalizeAllowedSalaryTypes(allowedTypes)
  const ranges = typeRanges ?? buildSalaryTypeRanges(source)
  return allowed.some((type) => {
    const range = ranges?.[type]
    return Boolean(range) && isSalaryFilterConfigured(range.low, range.high)
  })
}

/**
 * 薪资维度是否参与判定。
 *
 * 三种情况任一成立即参与：白名单为空（无效配置，交给调用方报错）、
 * 白名单没有覆盖全部五种类型（类型门槛本身会拦职位）、或已勾选类型里
 * 至少填了一个区间。五种全勾且都没填区间时，薪资维度没有任何约束。
 */
export function isSalaryFilterDimensionEnabled({
  allowedTypes,
  typeRanges,
  ...source
} = {}) {
  const allowed = normalizeAllowedSalaryTypes(allowedTypes)
  if (allowed.length === 0) return true
  if (allowed.length < ALL_SALARY_TYPES.length) return true
  return isAnySalaryRangeConfigured({ allowedTypes: allowed, typeRanges, ...source })
}

/**
 * 把用户填写的一侧边界归一为 `number | null`。
 *
 * 返回 `null` 表示**不设限**。空字符串、纯空白、非数字、负数、以及 **0**
 * 都按不设限处理——与原实现 `parseFloat(x) || null` 的结果逐例一致。
 * 把 0 当成真实边界会出事：「上限 0k」会拦下所有岗位，而用户填 0 的本意几乎
 * 一定是「没设」。
 *
 * @param {unknown} value
 * @returns {number | null}
 */
export function parseSalaryBound(value) {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return parsed
}

/**
 * 用户期望的薪资区间。两侧都归一过，且在都给出时保证 low <= high
 * （用户把上下限填反了不该导致一个都投不出去）。
 *
 * @returns {[number | null, number | null]}
 */
export function normalizeExpectInterval(expectLow, expectHigh) {
  const low = parseSalaryBound(expectLow)
  const high = parseSalaryBound(expectHigh)
  if (low !== null && high !== null && low > high) {
    return [high, low]
  }
  return [low, high]
}

/** 用户是否真的设置了薪资筛选（两侧都不设限就等于没开） */
export function isSalaryFilterConfigured(expectLow, expectHigh) {
  const [low, high] = normalizeExpectInterval(expectLow, expectHigh)
  return low !== null || high !== null
}

/**
 * 岗位一侧的区间。
 *
 * 按年包比较时，把「月薪 k × 发薪月数」折算成「万/年」与用户填的年包对齐；
 * 岗位没写几薪时按 12 个月算。
 *
 * @param {{ low: number | null, high: number | null, month: number | null }} jobSalary
 * @param {number} calculateWay
 * @returns {[number | null, number | null]}
 */
export function toJobInterval(jobSalary, calculateWay) {
  const low = typeof jobSalary?.low === 'number' ? jobSalary.low : null
  const high = typeof jobSalary?.high === 'number' ? jobSalary.high : null
  if (calculateWay !== SalaryCalculateWay.ANNUAL_PACKAGE) {
    return [low, high]
  }
  const month = typeof jobSalary?.month === 'number' && jobSalary.month > 0 ? jobSalary.month : 12
  const toAnnual = (v) => (v === null ? null : (v * month) / 10)
  return [toAnnual(low), toAnnual(high)]
}

/**
 * 岗位薪资是否落在用户勾选/期望范围内。
 *
 * 先判类型门槛：类型未知或不在白名单内直接返回 false。
 * 类型 1 继续按月薪 K / 年包比较；类型 2-5 各自用该类型的期望区间比较，
 * 不跨单位换算。某类型两侧都没填时，该类型视为不设薪资限制。
 *
 * @param {object} params
 * @param {{ low?: number | null, high?: number | null, month?: number | null, type?: number | null }} params.jobSalary
 *   页面文案解析结果 / 岗位库行
 * @param {unknown} [params.expectLow] 类型 1 的下限（可与 typeRanges 二选一）
 * @param {unknown} [params.expectHigh] 类型 1 的上限
 * @param {number} [params.calculateWay] 类型 1 的月薪/年包口径
 * @param {unknown} [params.allowedTypes] 计薪方式白名单；缺省 `[1]`
 * @param {Record<number, { low?: unknown, high?: unknown, calculateWay?: number }>} [params.typeRanges]
 * @param {object} [params.typeRangeSource] 扁平薪资字段来源（boss.json 形状）
 * @returns {boolean}
 */
export function isSalarySuit({
  jobSalary,
  expectLow,
  expectHigh,
  calculateWay,
  allowedTypes,
  typeRanges,
  typeRangeSource
}) {
  const type = resolveJobSalaryType(jobSalary)
  if (type === null) return false
  if (!isSalaryTypeAllowed(type, allowedTypes)) return false

  if (type === SalaryType.MONTH_K) {
    const range = typeRanges?.[SalaryType.MONTH_K]
    const low = expectLow ?? range?.low
    const high = expectHigh ?? range?.high
    const way = calculateWay ?? range?.calculateWay ?? SalaryCalculateWay.MONTH_SALARY
    if (way !== SalaryCalculateWay.MONTH_SALARY && way !== SalaryCalculateWay.ANNUAL_PACKAGE) {
      // 未知的比较方式不做判断——宁可不拦，也不要按一个没定义的口径拦掉所有岗位
      return true
    }
    return hasIntersection(toJobInterval(jobSalary, way), normalizeExpectInterval(low, high))
  }

  const range = getSalaryTypeRange(type, typeRangeSource, typeRanges)
  return hasIntersection(
    [
      typeof jobSalary?.low === 'number' ? jobSalary.low : null,
      typeof jobSalary?.high === 'number' ? jobSalary.high : null
    ],
    normalizeExpectInterval(range.low, range.high)
  )
}
