import { MarkAsNotSuitReason } from '@geekgeekrun/sqlite-plugin/dist/enums'
/**
 * 条件 key -> 持久化用的不合适原因。
 *
 * `notSuitReasonIdToStrategyMap` 的 key 是「筛选条件名」，不是原因 id；
 * 两者一一对应。以前只把实际执行标记的那一条写进 markReason，其余命中条件被丢掉。
 */
export const NOT_SUIT_CONDITION_REASON_MAP = {
  companyName: MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT,
  active: MarkAsNotSuitReason.BOSS_INACTIVE,
  city: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT,
  workExp: MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT,
  jobDetail: MarkAsNotSuitReason.JOB_NOT_SUIT,
  salary: MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT
}

/**
 * 把命中的条件 key 集合翻译成去重后的原因数组（保持条件出现顺序）。
 *
 * @param {Record<string, unknown>} conditionMap
 * @returns {number[]}
 */
export function resolveNotSuitReasonCodes(conditionMap) {
  const codes = []
  for (const key of Object.keys(conditionMap ?? {})) {
    const reason = NOT_SUIT_CONDITION_REASON_MAP[key]
    if (reason !== undefined && !codes.includes(reason)) {
      codes.push(reason)
    }
  }
  return codes
}
