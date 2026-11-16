import { MarkAsNotSuitOp } from '@geekgeekrun/sqlite-plugin/dist/enums.js'
import { parseSalary } from '@geekgeekrun/sqlite-plugin/dist/utils/parser.js'
import {
  ALL_SALARY_TYPES,
  isSalaryFilterDimensionEnabled,
  isSalarySuit,
  normalizeAllowedSalaryTypes,
  resolveJobSalaryType
} from './salary-filter.mjs'

/**
 * 列表页的预屏蔽：哪些岗位不必进详情页就能判定不合适。
 *
 * 目前只做**城市**一项——岗位列表里就带城市名，不进详情也知道。
 *
 * ——这里修掉过一个会让人完全摸不着头脑的缺陷——
 *
 * 原实现的触发条件是三选一（城市 / 工作经验 / 薪资 任一项处于「只跳过、不标记」），
 * 而循环体**只按城市**屏蔽，且没有再检查城市清单是不是空的：
 *
 * ```js
 * if ((城市…) || (工作经验…) || (薪资筛选已开 && 策略为 NO_OP)) {
 *   for (const it of jobListData) {
 *     if (!expectCityList.includes(it.cityName)) blockJobNotSuit.add(it.encryptJobId)
 *   }
 * }
 * ```
 *
 * 当触发它的是**薪资或工作经验**那两条、而用户**没填城市**时，
 * `![].includes(任何城市)` 恒为真——**列表里每一个岗位都被屏蔽**，
 * 一轮下来一个也投不出去，最后报「当前筛选条件下找不到岗位」。
 *
 * 这条在默认模板下就能撞上：`expectCityList` 默认是 `[]`，
 * `expectSalaryNotMatchStrategy` 缺省即 `NO_OP`——
 * **新用户只要设一个薪资下限、不填城市，就会一个岗位都投不出去**，
 * 而现象看上去跟「这个筛选条件下确实没有岗位」一模一样。
 *
 * 修法：按城市屏蔽的前提，必须是用户真的填了城市清单。
 */

/**
 * @param {Array<{ encryptJobId: string, cityName?: string }>} jobList
 * @param {object} config
 * @returns {string[]} 应当加入屏蔽集合的岗位 id
 */
export function pickCityMismatchJobIds(jobList, config) {
  if (!shouldPreBlockByCity(config)) {
    return []
  }
  const wanted = config.expectCityList
  return (jobList ?? [])
    .filter((it) => !wanted.includes(it?.cityName))
    .map((it) => it?.encryptJobId)
    .filter((id) => typeof id === 'string' && id !== '')
}

/**
 * 列表阶段只按**计薪方式**判定不合适的职位 id。
 *
 * AI 模式只用这把尺：类型白名单是确定性硬门槛，类型内的薪资范围仍交给模型。
 * 五种类型全选时类型门槛不生效，返回空数组（类型未知按信息不足处理）。
 */
export function pickSalaryTypeMismatchJobIds(jobList, config = {}) {
  const allowed = normalizeAllowedSalaryTypes(config.expectSalaryTypeList)
  if (allowed.length >= ALL_SALARY_TYPES.length) return []
  return (jobList ?? [])
    .filter((it) => {
      const type = resolveJobSalaryType(parseSalary(it?.salaryDesc))
      return type === null || !allowed.includes(type)
    })
    .map((it) => it?.encryptJobId)
    .filter((id) => typeof id === 'string' && id !== '')
}

/**
 * 列表阶段能直接判定「薪资不合适」的职位 id。
 *
 * 覆盖两类：计薪方式不在白名单（含无法归类），以及已勾选类型但区间不匹配。
 * 调用方按 `expectSalaryNotMatchStrategy` 决定这些 id 是直接 block，还是进入详情
 * 执行本地/BOSS 标记；本函数只回答「薪资维度是否不合适」，不决定处置方式。
 */
export function pickSalaryMismatchJobIds(jobList, config = {}) {
  if (
    !isSalaryFilterDimensionEnabled({
      ...config,
      allowedTypes: config.expectSalaryTypeList
    })
  ) {
    return []
  }
  return (jobList ?? [])
    .filter((it) => {
      const jobSalary = parseSalary(it?.salaryDesc)
      return !isSalarySuit({
        jobSalary,
        expectLow: config.expectSalaryLow,
        expectHigh: config.expectSalaryHigh,
        calculateWay: config.expectSalaryCalculateWay,
        allowedTypes: config.expectSalaryTypeList,
        typeRangeSource: config
      })
    })
    .map((it) => it?.encryptJobId)
    .filter((id) => typeof id === 'string' && id !== '')
}

/**
 * 是否执行「按城市预屏蔽」。
 *
 * 两个条件缺一不可：
 * 1. **用户填了城市清单**——没填就无从谈起「城市不符」；
 * 2. 这几项筛选里至少有一项是「只跳过、不标记」。标记类策略要进详情页才能标，
 *    预屏蔽会让它们失去被标记的机会。
 */
export function shouldPreBlockByCity({
  expectCityList,
  expectCityNotMatchStrategy,
  expectWorkExpList,
  expectWorkExpNotMatchStrategy,
  isSalaryFilterEnabled,
  salaryNotMatchStrategyScope
}) {
  if (!Array.isArray(expectCityList) || expectCityList.length === 0) {
    return false
  }
  return Boolean(
    expectCityNotMatchStrategy === MarkAsNotSuitOp.NO_OP ||
      (expectWorkExpNotMatchStrategy === MarkAsNotSuitOp.NO_OP &&
        Array.isArray(expectWorkExpList) &&
        expectWorkExpList.length) ||
      (salaryNotMatchStrategyScope === MarkAsNotSuitOp.NO_OP && isSalaryFilterEnabled)
  )
}
