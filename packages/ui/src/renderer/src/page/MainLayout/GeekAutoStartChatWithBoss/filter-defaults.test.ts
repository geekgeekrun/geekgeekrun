import { describe, expect, it } from 'vitest'
import defaultBossConfigJson from '@geekgeekrun/geek-auto-start-chat-with-boss/default-config-file/boss.json'
import {
  JobDetailRegExpMatchLogic,
  SalaryCalculateWay,
  SalaryType
} from '@geekgeekrun/sqlite-plugin/src/enums'
import { FILTER_RESET_TO_DEFAULT } from './filter-defaults'
import { salaryTypeGroups } from './common'

const template = defaultBossConfigJson as Record<string, unknown>

describe('FILTER_RESET_TO_DEFAULT', () => {
  it('七个筛选项都有重置目标', () => {
    expect(Object.keys(FILTER_RESET_TO_DEFAULT).sort()).toEqual([
      'blockCompanyNameRegExpStr',
      'expectCityList',
      'expectCompanies',
      'expectJobInfo',
      'expectSalaryTypeList',
      'expectWorkExpList',
      'markAsNotActiveSelectedTimeRange'
    ])
  })

  it('默认值取自 default-config-file/boss.json', () => {
    // 期望投递公司在表单里是逗号分隔字符串，模板为 []
    expect(FILTER_RESET_TO_DEFAULT.expectCompanies).toEqual({
      expectCompanies: (template.expectCompanies as string[]).join(',')
    })
    expect(FILTER_RESET_TO_DEFAULT.expectCityList).toEqual({ expectCityList: [] })
    // 模板没有 expectWorkExpList，按加载配置时的回退值清空
    expect(FILTER_RESET_TO_DEFAULT.expectWorkExpList).toEqual({ expectWorkExpList: [] })
    expect(FILTER_RESET_TO_DEFAULT.blockCompanyNameRegExpStr).toEqual({
      blockCompanyNameRegExpStr: template.blockCompanyNameRegExpStr
    })
    expect(FILTER_RESET_TO_DEFAULT.expectJobInfo).toEqual({
      jobDetailRegExpMatchLogic: JobDetailRegExpMatchLogic.EVERY,
      expectJobNameRegExpStr: '',
      expectJobTypeRegExpStr: '',
      expectJobDescRegExpStr: ''
    })
    expect(FILTER_RESET_TO_DEFAULT.markAsNotActiveSelectedTimeRange).toEqual({
      markAsNotActiveSelectedTimeRange: template.markAsNotActiveSelectedTimeRange
    })
  })

  it('薪资重置回到模板的月薪 K，并清空全部计薪方式的区间', () => {
    expect(FILTER_RESET_TO_DEFAULT.expectSalaryTypeList).toEqual({
      expectSalaryTypeList: [SalaryType.MONTH_K],
      expectSalaryCalculateWay: SalaryCalculateWay.MONTH_SALARY,
      ...Object.fromEntries(
        salaryTypeGroups.flatMap((group) => [
          [group.lowKey, null],
          [group.highKey, null]
        ])
      )
    })
  })

  it('模板里存在的字段与重置目标逐项一致', () => {
    for (const defaults of Object.values(FILTER_RESET_TO_DEFAULT)) {
      for (const [field, value] of Object.entries(defaults)) {
        // 表单把公司名单拼成字符串，逐项比对没有意义
        if (field === 'expectCompanies' || !(field in template)) continue
        expect(value, field).toEqual(template[field])
      }
    }
  })

  it('数组默认值是拷贝，重置不会污染导入的模板', () => {
    expect(FILTER_RESET_TO_DEFAULT.expectCityList.expectCityList).not.toBe(
      template.expectCityList
    )
    expect(FILTER_RESET_TO_DEFAULT.expectSalaryTypeList.expectSalaryTypeList).not.toBe(
      template.expectSalaryTypeList
    )
  })
})
