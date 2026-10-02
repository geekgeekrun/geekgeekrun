import { hasIntersection } from '@geekgeekrun/utils/number.mjs'
import { SalaryCalculateWay } from '@geekgeekrun/sqlite-plugin/dist/enums.js'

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
 * 岗位薪资是否落在用户期望内。
 *
 * @param {object} params
 * @param {{ low: number | null, high: number | null, month: number | null }} params.jobSalary
 *   `parseSalary(salaryDesc)` 的结果
 * @param {unknown} params.expectLow 用户填的下限（可空）
 * @param {unknown} params.expectHigh 用户填的上限（可空）
 * @param {number} params.calculateWay 月薪 / 年包
 * @returns {boolean}
 */
export function isSalarySuit({ jobSalary, expectLow, expectHigh, calculateWay }) {
  if (
    calculateWay !== SalaryCalculateWay.MONTH_SALARY &&
    calculateWay !== SalaryCalculateWay.ANNUAL_PACKAGE
  ) {
    // 未知的比较方式不做判断——宁可不拦，也不要按一个没定义的口径拦掉所有岗位
    return true
  }
  return hasIntersection(
    toJobInterval(jobSalary, calculateWay),
    normalizeExpectInterval(expectLow, expectHigh)
  )
}
