/** 「100-499人」→ [100, 499]；「10000人以上」→ [10000, null]；无法识别 → [null, null] */
export function parseCompanyScale(str: string): [number | null, number | null]

/** parseCompanyScale 的逆向：把区间还原成展示文案 */
export function formatCompanyScale(low: number | null, high: number | null): string

/**
 * 「20-35k·14薪」→ { low: 20, high: 35, month: 14, type: 1 }
 * 「1000-1200元/天」→ { low: 1000, high: 1200, month: null, type: 4 }
 * 只接受双端区间；「200元/天」「面议」→ 所有字段为 null
 */
export function parseSalary(str: string): {
  low: number | null
  high: number | null
  month: number | null
  /** 1=K/月、2=元/月、3=元/周、4=元/天、5=元/时；无法归类为 null */
  type: number | null
}

/** 按 `salaryType` 把职位薪资回显为 K / 元/月 / 元/周 / 元/天 / 元/时；数值不完整或无法解析时回退 `salaryDesc` */
export function formatJobSalary(jobSalary?: {
  salaryType?: number | null
  salaryLow?: number | null
  salaryHigh?: number | null
  salaryMonth?: number | null
  salaryDesc?: string | null
}): string
