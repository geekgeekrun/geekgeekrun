import { activeDescList } from './constant.mjs'

/**
 * BOSS 活跃度判定。
 *
 * `activeDescList` 是一条**从最不活跃到最活跃**的有序枚举，下标即活跃度：
 * 1 = 半年前活跃 … 13 = 刚刚活跃（下标 0 是占位的空串，不是一档真实活跃度）。
 * 用户用 `markAsNotActiveSelectedTimeRange` 划一条线，线上（含）的都算不活跃。
 *
 * ——这里原本有一个只在「页面没给活跃时间」时才暴露的缺陷——
 *
 * 原实现只处理了**空字符串**一种缺失形态：
 *
 * ```js
 * if (activeTimeDescForCompare === '') activeTimeDescForCompare = '半年前活跃'
 * const indexOfActiveText = activeDescList.indexOf(activeTimeDescForCompare)
 * if (range > 0 && indexOfActiveText > 0 && indexOfActiveText <= range) { 判为不活跃 }
 * ```
 *
 * 而页面拿不到活跃时间时，`activeTimeDesc` 也可能是 `null` / `undefined`
 * （用户本地库里 `lastActiveStatus` 为 NULL 的有 88 条、为空串的有 404 条，
 * 两种形态都真实存在）。这两种走不进上面那个 `=== ''` 分支，
 * `indexOf(null)` 得到 **-1**，`-1 > 0` 为假——于是**判定被整个跳过**，
 * 职位当作活跃度合格放行。
 *
 * 同一个洞还盖着另一种情况：BOSS 改了文案（出现枚举里没有的说法）时，
 * `indexOf` 同样返回 -1，同样被当成活跃。
 *
 * 现在的规则是：**凡是解析不出活跃度的，一律按最不活跃处理**。
 * 拿不到信息时倾向于不投递——投错了要占用户一次沟通机会，还可能惊动对方；
 * 少投一个的代价小得多。
 */

/** 最不活跃的那一档（半年前活跃）在枚举里的下标 */
export const LEAST_ACTIVE_INDEX = 1

/**
 * 把活跃度文案解析成枚举下标。解析不出一律回落为最不活跃。
 *
 * @param {unknown} activeTimeDesc
 * @returns {{ index: number, recognized: boolean, missing: boolean }}
 *   `missing` 区分「页面没给」（空/缺失）与「给了但不认识」（文案变了），
 *   两者都按最不活跃处理，但后者值得告警——它意味着枚举该更新了。
 */
export function resolveActiveIndex(activeTimeDesc) {
  if (
    activeTimeDesc === null ||
    activeTimeDesc === undefined ||
    typeof activeTimeDesc !== 'string' ||
    activeTimeDesc.trim() === ''
  ) {
    return { index: LEAST_ACTIVE_INDEX, recognized: false, missing: true }
  }
  const index = activeDescList.indexOf(activeTimeDesc)
  if (index <= 0) {
    // 下标 0 是占位空串，不是真实档位；-1 是枚举里没有的文案
    return { index: LEAST_ACTIVE_INDEX, recognized: false, missing: false }
  }
  return { index, recognized: true, missing: false }
}

/**
 * 该 BOSS 是否应判为「不活跃」。
 *
 * @param {unknown} activeTimeDesc 页面上的活跃时间文案
 * @param {number} markAsNotActiveSelectedTimeRange 用户划的线；`<= 0` 表示关闭该项筛选
 * @param {{ onUnknownDesc?: (desc: string) => void }} [hooks]
 *   遇到枚举里没有的文案时回调——**只有这一种情况告警**：
 *   页面没给活跃时间是常见现象，不值得刷屏；文案变了则意味着
 *   `activeDescList` 该更新了，不吭声的话所有职位都会被判为不活跃。
 * @returns {boolean}
 */
export function isBossNotActive(activeTimeDesc, markAsNotActiveSelectedTimeRange, hooks = {}) {
  if (!(markAsNotActiveSelectedTimeRange > 0)) {
    // 用户关掉了活跃度筛选，此时连「拿不到活跃时间」也不该拦
    return false
  }
  const { index, recognized, missing } = resolveActiveIndex(activeTimeDesc)
  if (!recognized && !missing) {
    hooks.onUnknownDesc?.(String(activeTimeDesc))
  }
  return index <= markAsNotActiveSelectedTimeRange
}
