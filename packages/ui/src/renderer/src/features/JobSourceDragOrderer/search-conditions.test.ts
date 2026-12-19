import { describe, expect, it } from 'vitest'
import {
  applyGeneratedSearchConditions,
  applySearchConditions,
  describeSearchConditionsSnapshot,
  hasSearchConditions,
  isSameSearchConditions,
  pickSearchConditions
} from './search-conditions'
import { formatJobSourceConfigToFormValue } from './job-source-model'

describe('搜索条件快照工具', () => {
  it('pickSearchConditions 把表单形态与配置形态归一成同一快照', () => {
    const form = {
      __jobSourceList: formatJobSourceConfigToFormValue([
        { type: 'expect', enabled: false },
        {
          type: 'search',
          enabled: true,
          children: [{ type: 'search-kw', enabled: true, keyword: ' 前端 ' }]
        }
      ]),
      combineRecommendJobFilterType: 2,
      staticCombineRecommendJobFilterConditions: [{ city: '杭州', salary: 406 }],
      anyCombineRecommendJobFilter: { cityList: ['北京'], salaryList: [] },
      isSkipEmptyConditionForCombineRecommendJobFilter: false
    }
    const snapshot = pickSearchConditions(form)
    expect(snapshot.jobSourceList).toEqual([
      { type: 'expect', enabled: false },
      {
        type: 'search',
        enabled: true,
        children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
      },
      { type: 'recommend', enabled: false }
    ])
    expect(snapshot.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: '杭州',
        salary: 406,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])
    expect(snapshot.anyCombineRecommendJobFilter.cityList).toEqual(['北京'])

    const configShape = {
      jobSourceList: [
        { type: 'expect', enabled: false },
        {
          type: 'search',
          enabled: true,
          children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
        }
      ],
      combineRecommendJobFilterType: 2,
      staticCombineRecommendJobFilterConditions: [
        { city: '杭州', salary: 406, experience: null, degree: null, industry: null, scale: null }
      ],
      anyCombineRecommendJobFilter: { cityList: ['北京'] },
      isSkipEmptyConditionForCombineRecommendJobFilter: false
    }
    expect(isSameSearchConditions(snapshot, pickSearchConditions(configShape))).toBe(true)
  })

  it('默认模板搜索条件不算有值；配置了来源/条件/遍历方式才算', () => {
    const defaultForm = {
      __jobSourceList: formatJobSourceConfigToFormValue([{ type: 'expect', enabled: true }]),
      combineRecommendJobFilterType: 2,
      staticCombineRecommendJobFilterConditions: [],
      anyCombineRecommendJobFilter: {
        cityList: [],
        salaryList: [],
        experienceList: [],
        degreeList: [],
        scaleList: [],
        industryList: []
      },
      isSkipEmptyConditionForCombineRecommendJobFilter: false
    }
    expect(hasSearchConditions(pickSearchConditions(defaultForm))).toBe(false)
    expect(
      hasSearchConditions(
        pickSearchConditions({
          ...defaultForm,
          __jobSourceList: formatJobSourceConfigToFormValue([
            { type: 'expect', enabled: true },
            {
              type: 'search',
              enabled: true,
              children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
            }
          ])
        })
      )
    ).toBe(true)
    expect(
      hasSearchConditions(
        pickSearchConditions({
          ...defaultForm,
          combineRecommendJobFilterType: 1,
          anyCombineRecommendJobFilter: { ...defaultForm.anyCombineRecommendJobFilter, cityList: ['杭州'] }
        })
      )
    ).toBe(true)
  })

  it('applySearchConditions 只覆盖搜索条件字段并恢复带标签的表单形态', () => {
    const snapshot = {
      jobSourceList: [
        { type: 'expect', enabled: true },
        {
          type: 'search',
          enabled: true,
          children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
        }
      ],
      combineRecommendJobFilterType: 1,
      staticCombineRecommendJobFilterConditions: [{ city: '杭州', salary: 406 }],
      anyCombineRecommendJobFilter: { cityList: ['北京'], salaryList: [405] },
      isSkipEmptyConditionForCombineRecommendJobFilter: true
    }
    const form: Record<string, any> = {
      expectCityList: ['上海'],
      __jobSourceList: formatJobSourceConfigToFormValue([]),
      isSageTimeEnabled: true
    }
    applySearchConditions(form, snapshot)
    expect(form.expectCityList).toEqual(['上海'])
    expect(form.isSageTimeEnabled).toBe(true)
    expect(form.combineRecommendJobFilterType).toBe(1)
    expect(form.isSkipEmptyConditionForCombineRecommendJobFilter).toBe(true)
    expect(form.anyCombineRecommendJobFilter.cityList).toEqual(['北京'])
    expect(form.staticCombineRecommendJobFilterConditions[0]).toMatchObject({
      city: '杭州',
      salary: 406
    })
    const search = form.__jobSourceList.find((it: any) => it.type === 'search')
    expect(search.enabled).toBe(true)
    expect(search.label).toBe('通过搜索找到的职位')
    expect(search.children[0].keyword).toBe('前端')
  })

  it('applyGeneratedSearchConditions 替换来源与固定条件并切换遍历方式', () => {
    const form: Record<string, any> = {
      expectCityList: ['杭州'],
      __jobSourceList: formatJobSourceConfigToFormValue([]),
      combineRecommendJobFilterType: 1,
      staticCombineRecommendJobFilterConditions: [{ city: '旧城市' }]
    }
    applyGeneratedSearchConditions(form, {
      jobSourceList: [
        { type: 'expect', enabled: true },
        {
          type: 'search',
          enabled: true,
          children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
        }
      ],
      staticCombineRecommendJobFilterConditions: [{ city: '杭州', salary: 406 }],
      combineRecommendJobFilterType: 2
    })
    expect(form.expectCityList).toEqual(['杭州'])
    expect(form.combineRecommendJobFilterType).toBe(2)
    expect(form.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: '杭州',
        salary: 406,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])
    expect(form.__jobSourceList.find((it: any) => it.type === 'search').children[0].keyword).toBe(
      '前端'
    )
  })

  it('旧配置只有部分字段时也能提取快照（供向导覆盖前保存）', () => {
    const snapshot = pickSearchConditions({
      configVersion: 1,
      jobSourceList: [
        { type: 'expect', enabled: true },
        {
          type: 'search',
          enabled: true,
          children: [{ type: 'search-kw', enabled: true, keyword: '旧关键词' }]
        }
      ],
      combineRecommendJobFilterType: 2,
      staticCombineRecommendJobFilterConditions: [
        { city: '北京', salary: null, experience: null, degree: null, industry: null, scale: null }
      ]
    })
    expect(snapshot.jobSourceList.find((it) => it.type === 'search')).toEqual({
      type: 'search',
      enabled: true,
      children: [{ type: 'search-kw', enabled: true, keyword: '旧关键词' }]
    })
    expect(snapshot.staticCombineRecommendJobFilterConditions[0]?.city).toBe('北京')
  })

  it('摘要展示启用的来源/关键词、遍历方式与组合条件', () => {
    const entries = describeSearchConditionsSnapshot({
      jobSourceList: [
        { type: 'expect', enabled: true },
        {
          type: 'search',
          enabled: true,
          children: [
            { type: 'search-kw', enabled: true, keyword: '前端' },
            { type: 'search-kw', enabled: true, keyword: 'React' }
          ]
        }
      ],
      combineRecommendJobFilterType: 2,
      staticCombineRecommendJobFilterConditions: [{ city: '杭州', salary: 406, experience: 105 }]
    })
    expect(entries).toEqual([
      {
        label: '职位来源',
        value: '根据设置的求职期望推荐的职位；通过搜索找到的职位（关键词：前端、React）'
      },
      { label: '遍历方式', value: '固定组合条件' },
      { label: '固定组合条件', value: '杭州 / 薪资：20-50K / 经验：3-5年' }
    ])
  })
})
