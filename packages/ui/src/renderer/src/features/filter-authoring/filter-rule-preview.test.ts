import { describe, expect, it } from 'vitest'
import { computeRulePreviewRowSpans, describeGeneratedRuleFields } from './filter-rule-preview'

function valueOf(fields: Record<string, unknown>, key: string) {
  return describeGeneratedRuleFields(fields).find((entry) => entry.key === key)?.value
}

describe('describeGeneratedRuleFields', () => {
  it('月薪的薪资上下限带 K 单位', () => {
    const fields = {
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 100,
      expectSalaryHigh: null
    }
    expect(valueOf(fields, 'expectSalaryLow')).toBe('100K')
    expect(valueOf(fields, 'expectSalaryHigh')).toBe('未设置')
  })

  it('年包的薪资上下限带万单位', () => {
    const fields = {
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50.5
    }
    expect(valueOf(fields, 'expectSalaryLow')).toBe('30万')
    expect(valueOf(fields, 'expectSalaryHigh')).toBe('50.5万')
  })

  it('计算方式缺失时按月薪单位展示', () => {
    expect(valueOf({ expectSalaryLow: 20 }, 'expectSalaryLow')).toBe('20K')
  })

  it.each([
    ['expectSalaryMonthYuanLow', '兼职工作元/月薪资下限', 10000, 2],
    ['expectSalaryMonthYuanHigh', '兼职工作元/月薪资上限', 15000, 2],
    ['expectSalaryWeekYuanLow', '兼职工作元/周薪资下限', 1000, 3],
    ['expectSalaryWeekYuanHigh', '兼职工作元/周薪资上限', 1200, 3],
    ['expectSalaryDayYuanLow', '兼职/实习工作元/天薪资下限', 1000, 4],
    ['expectSalaryDayYuanHigh', '兼职/实习工作元/天薪资上限', 1200, 4],
    ['expectSalaryHourYuanLow', '兼职工作元/时薪资下限', 100, 5],
    ['expectSalaryHourYuanHigh', '兼职工作元/时薪资上限', 500, 5]
  ])('元制薪资字段 %s 使用 %s 标签', (key, label, value, type) => {
    const entry = describeGeneratedRuleFields({
      expectSalaryTypeList: [type],
      [key]: value
    }).find((it) => it.key === key)
    expect(entry).toMatchObject({ label, value: String(value) })
  })

  it('未勾选的计薪方式不展示对应薪资行', () => {
    const keys = describeGeneratedRuleFields({
      expectSalaryTypeList: [4],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 20,
      expectSalaryHigh: 30,
      expectSalaryMonthYuanLow: 10000,
      expectSalaryMonthYuanHigh: 15000,
      expectSalaryWeekYuanLow: 1000,
      expectSalaryWeekYuanHigh: 1200,
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200,
      expectSalaryHourYuanLow: 100,
      expectSalaryHourYuanHigh: 500
    }).map((it) => it.key)
    expect(keys).toEqual([
      'expectSalaryTypeList',
      'expectSalaryDayYuanLow',
      'expectSalaryDayYuanHigh'
    ])
  })

  it('薪资字段带工作类型前缀', () => {
    const labels = Object.fromEntries(
      describeGeneratedRuleFields({
        expectSalaryTypeList: [1, 2, 3, 4, 5],
        expectSalaryCalculateWay: 1,
        expectSalaryLow: 20,
        expectSalaryHigh: 30,
        expectSalaryMonthYuanLow: 10000,
        expectSalaryWeekYuanLow: 1000,
        expectSalaryDayYuanLow: 100,
        expectSalaryHourYuanLow: 10
      }).map((it) => [it.key, it.label])
    )
    expect(labels.expectSalaryCalculateWay).toBe('全职工作薪资计算方式')
    expect(labels.expectSalaryLow).toBe('全职工作薪资下限')
    expect(labels.expectSalaryMonthYuanLow).toBe('兼职工作元/月薪资下限')
    expect(labels.expectSalaryDayYuanLow).toBe('兼职/实习工作元/天薪资下限')
    expect(labels.expectSalaryHourYuanLow).toBe('兼职工作元/时薪资下限')
  })

  it('计薪方式字段按固定顺序展示五种标签', () => {
    expect(
      valueOf({ expectSalaryTypeList: [1, 2, 3, 4, 5] }, 'expectSalaryTypeList')
    ).toBe('月薪 K、元/月、元/周、元/天、元/时')
  })

  it('公司字段为空时说明无法生成的原因，并标记为提示行', () => {
    const entries = describeGeneratedRuleFields({
      expectCompanies: '',
      blockCompanyNameRegExpStr: ''
    })
    for (const key of ['expectCompanies', 'blockCompanyNameRegExpStr']) {
      const entry = entries.find((it) => it.key === key)
      expect(entry?.value).toBe('未生成（部分公司注册的主体较多，不便枚举；请手动维护）')
      expect(entry?.unavailable).toBe(true)
    }
    // 其它字段的空值仍显示「未设置」，不套提示色
    expect(describeGeneratedRuleFields({ expectCityList: [] })[0].unavailable).toBe(false)
  })

  it('按字段展示不合适处理与标注范围', () => {
    const entries = describeGeneratedRuleFields(
      {
        expectCompanies: [],
        expectCityList: ['北京'],
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 20,
        expectWorkExpList: ['3-5年'],
        blockCompanyNameRegExpStr: '外包',
        jobDetailRegExpMatchLogic: 1,
        expectJobNameRegExpStr: 'Java',
        markAsNotActiveSelectedTimeRange: 7
      },
      {
        expectCityNotMatchStrategy: 1,
        strategyScopeOptionWhenMarkJobCityNotMatch: 1,
        expectSalaryNotMatchStrategy: 3,
        expectWorkExpNotMatchStrategy: 2,
        strategyScopeOptionWhenMarkJobWorkExpNotMatch: 2,
        blockCompanyNameRegMatchStrategy: 2,
        jobNotMatchStrategy: 1,
        jobNotActiveStrategy: 3
      }
    )
    const byKey = Object.fromEntries(entries.map((it) => [it.key, it]))
    expect(byKey.expectCityList).toMatchObject({
      handling: '在 BOSS 上标记不合适',
      scope: '所有职位'
    })
    expect(byKey.expectSalaryCalculateWay).toMatchObject({
      handling: '仅本次运行跳过，不标记',
      scope: '不适用'
    })
    expect(byKey.expectSalaryLow).toMatchObject({
      handling: '仅本次运行跳过，不标记',
      scope: '不适用'
    })
    expect(byKey.expectWorkExpList).toMatchObject({
      handling: '在本地标记不合适',
      scope: '仅期望公司匹配的职位'
    })
    expect(byKey.blockCompanyNameRegExpStr).toMatchObject({
      handling: '在本地标记不合适',
      scope: '不适用'
    })
    expect(byKey.jobDetailRegExpMatchLogic).toMatchObject({
      handling: '在 BOSS 上标记不合适',
      scope: '不适用'
    })
    expect(byKey.expectJobNameRegExpStr).toMatchObject({
      handling: '在 BOSS 上标记不合适',
      scope: '不适用'
    })
    expect(byKey.markAsNotActiveSelectedTimeRange).toMatchObject({
      handling: '仅本次运行跳过，不标记',
      scope: '不适用'
    })
    expect(byKey.expectCompanies).toMatchObject({ handling: '不适用', scope: '不适用' })
  })

  it('筛选条件未设置时处理方式与范围都显示不适用', () => {
    const entries = describeGeneratedRuleFields(
      {
        expectCompanies: [],
        blockCompanyNameRegExpStr: '',
        expectCityList: [],
        expectSalaryTypeList: [1, 2, 3, 4, 5],
        expectSalaryCalculateWay: 1,
        expectSalaryLow: null,
        expectSalaryHigh: null,
        expectSalaryMonthYuanLow: null,
        expectSalaryMonthYuanHigh: null,
        expectSalaryWeekYuanLow: null,
        expectSalaryWeekYuanHigh: null,
        expectSalaryDayYuanLow: null,
        expectSalaryDayYuanHigh: null,
        expectSalaryHourYuanLow: null,
        expectSalaryHourYuanHigh: null,
        expectWorkExpList: [],
        jobDetailRegExpMatchLogic: 1,
        expectJobNameRegExpStr: '',
        expectJobTypeRegExpStr: '',
        expectJobDescRegExpStr: '',
        markAsNotActiveSelectedTimeRange: 0
      },
      {
        jobNotMatchStrategy: 1,
        expectCityNotMatchStrategy: 1,
        expectSalaryNotMatchStrategy: 1,
        expectWorkExpNotMatchStrategy: 1,
        blockCompanyNameRegMatchStrategy: 1,
        jobNotActiveStrategy: 1
      }
    )
    for (const entry of entries) {
      expect(entry.handling).toBe('不适用')
      expect(entry.scope).toBe('不适用')
    }
  })

  it('只有已设置条件的字段展示处理方式', () => {
    const entries = describeGeneratedRuleFields(
      {
        expectCityList: ['北京'],
        expectSalaryLow: 20,
        expectSalaryCalculateWay: 1,
        jobDetailRegExpMatchLogic: 1
      },
      {
        expectCityNotMatchStrategy: 1,
        strategyScopeOptionWhenMarkJobCityNotMatch: 1,
        expectSalaryNotMatchStrategy: 2,
        strategyScopeOptionWhenMarkSalaryNotMatch: 2,
        jobNotMatchStrategy: 1
      }
    )
    const byKey = Object.fromEntries(entries.map((it) => [it.key, it]))
    expect(byKey.expectCityList).toMatchObject({
      handling: '在 BOSS 上标记不合适',
      scope: '所有职位'
    })
    expect(byKey.expectSalaryCalculateWay).toMatchObject({
      handling: '在本地标记不合适',
      scope: '仅期望公司匹配的职位'
    })
    expect(byKey.jobDetailRegExpMatchLogic).toMatchObject({ handling: '不适用', scope: '不适用' })
    expect(byKey.markAsNotActiveSelectedTimeRange).toBeUndefined()
  })

  it('薪资三行与职位四行合并处理列，非分组字段不合并', () => {
    const rows = [
      { key: 'expectCompanies' },
      { key: 'blockCompanyNameRegExpStr' },
      { key: 'expectCityList' },
      { key: 'expectSalaryCalculateWay' },
      { key: 'expectSalaryLow' },
      { key: 'expectSalaryHigh' },
      { key: 'expectWorkExpList' },
      { key: 'jobDetailRegExpMatchLogic' },
      { key: 'expectJobNameRegExpStr' },
      { key: 'expectJobTypeRegExpStr' },
      { key: 'expectJobDescRegExpStr' },
      { key: 'markAsNotActiveSelectedTimeRange' }
    ]
    expect(computeRulePreviewRowSpans(rows)).toEqual([1, 1, 1, 3, 0, 0, 1, 4, 0, 0, 0, 1])
    // 分组字段不相邻时不强行合并
    expect(
      computeRulePreviewRowSpans([{ key: 'expectSalaryLow' }, { key: 'expectCityList' }])
    ).toEqual([1, 1])
  })

  it('薪资计算方式排在上下限之前', () => {
    const keys = describeGeneratedRuleFields({
      expectSalaryLow: 20,
      expectSalaryCalculateWay: 1,
      expectSalaryHigh: 30
    }).map((it) => it.key)
    expect(keys).toEqual(['expectSalaryCalculateWay', 'expectSalaryLow', 'expectSalaryHigh'])
  })

  it('其余字段的展示不变', () => {
    const fields = {
      expectCityList: ['北京', '上海'],
      expectWorkExpList: [],
      jobDetailRegExpMatchLogic: 2,
      markAsNotActiveSelectedTimeRange: 7,
      expectJobNameRegExpStr: 'Java'
    }
    expect(valueOf(fields, 'expectCityList')).toBe('北京、上海')
    expect(valueOf(fields, 'expectWorkExpList')).toBe('未设置')
    expect(valueOf(fields, 'jobDetailRegExpMatchLogic')).toBe('任一匹配')
    expect(valueOf(fields, 'markAsNotActiveSelectedTimeRange')).toBe('本月活跃')
    expect(valueOf(fields, 'expectJobNameRegExpStr')).toBe('Java')
  })
})
