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

/** 「20-35k·14薪」→ { low: 20, high: 35, month: 14 }；缺项为 null */
export const parseSalary = (str) => {
  const result = {
    high: null,
    low: null,
    month: null
  }
  if (!str) {
    return result
  }

  const baseMatchResult = str.match(/([.\d]+)-([.\d]+)k/i)
  if (baseMatchResult) {
    const arr = [...baseMatchResult]
    arr.shift()
    Object.assign(result, {
      low: Number(arr[0]),
      high: Number(arr[1])
    })
  }

  const month = str.match(/([.\d]+)薪/)
  if (month) {
    const arr = [...month]
    arr.shift()
    Object.assign(result, {
      month: Number(arr[0])
    })
  }

  return result
}
