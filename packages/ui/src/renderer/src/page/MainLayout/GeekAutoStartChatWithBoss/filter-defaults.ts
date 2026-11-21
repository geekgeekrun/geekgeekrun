import defaultBossConfigJson from '@geekgeekrun/geek-auto-start-chat-with-boss/default-config-file/boss.json'
import { JobDetailRegExpMatchLogic, SalaryCalculateWay } from '@geekgeekrun/sqlite-plugin/src/enums'
import { salaryTypeGroups } from './common'

export type FilterStatusKey =
  | 'expectCompanies'
  | 'blockCompanyNameRegExpStr'
  | 'expectCityList'
  | 'expectSalaryTypeList'
  | 'expectWorkExpList'
  | 'expectJobInfo'
  | 'markAsNotActiveSelectedTimeRange'

/**
 * 双击圆点恢复的产品默认值：取首次运行时写入用户目录的模板
 * default-config-file/boss.json，模板缺省的字段按加载配置时的回退值处理。
 * 每个筛选项的键集合同时就是需要 clearValidate 的字段清单。
 */
const defaultBossConfig = defaultBossConfigJson as Record<string, unknown>

function defaultList(key: string): unknown[] {
  const value = defaultBossConfig[key]
  return Array.isArray(value) ? [...value] : []
}

function defaultText(key: string): string {
  const value = defaultBossConfig[key]
  return typeof value === 'string' ? value : ''
}

export const FILTER_RESET_TO_DEFAULT: Record<FilterStatusKey, Record<string, unknown>> = {
  expectCompanies: { expectCompanies: defaultList('expectCompanies').join(',') },
  blockCompanyNameRegExpStr: {
    blockCompanyNameRegExpStr: defaultText('blockCompanyNameRegExpStr')
  },
  expectCityList: { expectCityList: defaultList('expectCityList') },
  expectSalaryTypeList: {
    expectSalaryTypeList: defaultList('expectSalaryTypeList'),
    expectSalaryCalculateWay:
      defaultBossConfig.expectSalaryCalculateWay ?? SalaryCalculateWay.MONTH_SALARY,
    ...Object.fromEntries(
      salaryTypeGroups.flatMap((group) => [
        [group.lowKey, defaultBossConfig[group.lowKey] ?? null],
        [group.highKey, defaultBossConfig[group.highKey] ?? null]
      ])
    )
  },
  expectWorkExpList: { expectWorkExpList: defaultList('expectWorkExpList') },
  expectJobInfo: {
    jobDetailRegExpMatchLogic:
      defaultBossConfig.jobDetailRegExpMatchLogic ?? JobDetailRegExpMatchLogic.EVERY,
    expectJobNameRegExpStr: defaultText('expectJobNameRegExpStr'),
    expectJobTypeRegExpStr: defaultText('expectJobTypeRegExpStr'),
    expectJobDescRegExpStr: defaultText('expectJobDescRegExpStr')
  },
  markAsNotActiveSelectedTimeRange: {
    markAsNotActiveSelectedTimeRange: defaultBossConfig.markAsNotActiveSelectedTimeRange ?? 7
  }
}
