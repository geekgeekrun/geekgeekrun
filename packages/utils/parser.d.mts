/** 「100-499人」→ [100, 499]；「10000人以上」→ [10000, null]；无法识别 → [null, null] */
export function parseCompanyScale(str: string): [number | null, number | null]

/** parseCompanyScale 的逆向：把区间还原成展示文案 */
export function formatCompanyScale(low: number | null, high: number | null): string

/** 「20-35k·14薪」→ { low: 20, high: 35, month: 14 }；缺项为 null */
export function parseSalary(str: string): {
  low: number | null
  high: number | null
  month: number | null
}
