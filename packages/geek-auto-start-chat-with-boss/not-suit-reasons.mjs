import { MarkAsNotSuitOp, MarkAsNotSuitReason } from '@geekgeekrun/sqlite-plugin/dist/enums.js'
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
  salary: MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT,
  /** 薪资文案无法解析：只跳过、不标记 */
  salaryUnparsable: MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT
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

/** 评估器原因码 -> 条件 key；薪资的两种原因都归到 salary。 */
const REASON_CODE_TO_CONDITION = Object.freeze({
  COMPANY_BLOCKED: 'companyName',
  BOSS_INACTIVE: 'active',
  CITY_MISMATCH: 'city',
  WORK_EXP_MISMATCH: 'workExp',
  JOB_DETAIL_MISMATCH: 'jobDetail',
  SALARY_MISMATCH: 'salary',
  SALARY_UNPARSABLE: 'salaryUnparsable'
})

/**
 * 按 `NOT_SUIT_CONDITION_REASON_MAP` 的声明顺序把命中原因整理成「条件 -> 策略」。
 *
 * 这个顺序就是旧实现的标记优先级：同一岗位命中多个条件时，先列出的条件先执行。
 * 不要改成评估器 `reasons` 的输出顺序——两者不一致，会改变实际标记的原因。
 *
 * @param {string[]} reasonCodes
 * @param {Record<string, unknown>} strategyByCondition
 */
export function buildNotSuitConditionMap(reasonCodes, strategyByCondition = {}) {
  const hitConditions = new Set(
    (reasonCodes ?? []).map((code) => REASON_CODE_TO_CONDITION[code]).filter(Boolean)
  )
  const map = {}
  for (const key of Object.keys(NOT_SUIT_CONDITION_REASON_MAP)) {
    if (hitConditions.has(key)) {
      map[key] = strategyByCondition?.[key]
    }
  }
  return map
}

const MARK_STRATEGY_PRIORITY = Object.freeze([
  MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
  MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
  MarkAsNotSuitOp.NO_OP
])

/**
 * 选出一个要执行的条件：BOSS 标记 > 本地标记 > NO_OP。
 *
 * 同一优先级内按条件表的声明顺序取第一个，与旧实现三次 `.find()` 的结果一致；
 * 不能依赖调用方传入对象的插入顺序。
 *
 * @param {Record<string, unknown>} strategyByCondition
 * @returns {string | null}
 */
export function pickNotSuitMarkCondition(strategyByCondition) {
  const map = strategyByCondition ?? {}
  const conditionKeys = Object.keys(NOT_SUIT_CONDITION_REASON_MAP).filter((key) => key in map)
  for (const strategy of MARK_STRATEGY_PRIORITY) {
    const key = conditionKeys.find((it) => map[it] === strategy)
    if (key !== undefined) return key
  }
  return null
}
