import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import FilterConditionViewer from './index.vue'

const content = JSON.stringify({
  schemaVersion: 2,
  llmFilter: { matchType: 'ai', enabled: true, prompt: '只看北京的前端' },
  sources: [{ type: 'recommend' }, { type: 'search', keyword: '前端' }],
  jobDetail: { nameRegExp: '前端', typeRegExp: '', descRegExp: '', matchLogic: 1, notMatchStrategy: 1 },
  city: { values: ['北京', '上海'], notMatchStrategy: 3, scope: 2 },
  salary: {
    allowedTypes: [1, 4],
    low: 20,
    high: 35,
    calculateWay: 1,
    monthYuan: { low: null, high: null },
    weekYuan: { low: null, high: null },
    dayYuan: { low: 1000, high: 1200 },
    hourYuan: { low: null, high: null },
    enabled: true,
    notMatchStrategy: 3,
    scope: 2
  },
  workExp: { values: ['3-5年'], notMatchStrategy: 3, scope: 2 },
  company: { allowList: ['某某科技'], blockNameRegExp: '外包', blockStrategy: 1 },
  active: { rangeIndex: 7, rangeText: '本月活跃', strategy: 1 },
  combine: { type: 1, any: null, static: [], skipEmpty: true }
})

const regexContent = JSON.stringify({
  ...JSON.parse(content),
  llmFilter: { matchType: 'regex', enabled: false, prompt: '' }
})

describe('FilterConditionViewer', () => {
  it('AI 模式只展示 AI 筛选，不展示字符串/正则字段', () => {
    const wrapper = mount(FilterConditionViewer, { props: { content } })
    const text = wrapper.text()
    expect(text).toContain('AI 筛选')
    expect(text).toContain('AI 匹配')
    expect(text).toContain('只看北京的前端')
    expect(text).toContain('数据来源')
    expect(text).toContain('recommend、search: 前端')
    // 两套条件互斥：AI 模式下本地正则/城市/薪资等不参与判定，不再展示
    expect(text).not.toContain('职位名称正则')
    expect(text).not.toContain('期望城市')
    expect(text).not.toContain('公司名黑名单正则')
    expect(text).not.toContain('活跃度门槛')
    expect(text).not.toContain('全部满足（AND）')
    expect(text).not.toContain('共用字段来源')
  })

  it('字符串/正则模式只展示正则字段，不展示 AI 筛选', () => {
    const wrapper = mount(FilterConditionViewer, { props: { content: regexContent } })
    const text = wrapper.text()
    expect(text).toContain('职位名称正则')
    expect(text).toContain('期望城市')
    expect(text).toContain('计薪方式')
    expect(text).toContain('月薪 K、元/天')
    expect(text).toContain('1000-1200元/天')
    expect(text).toContain('北京、上海')
    expect(text).toContain('不操作')
    expect(text).toContain('全部满足（AND）')
    expect(text).toContain('本月活跃')
    expect(text).toContain('公司名黑名单正则')
    expect(text).toContain('外包')
    expect(text).toContain('数据来源')
    expect(text).not.toContain('AI 筛选')
    expect(text).not.toContain('匹配方式')
  })

  it('字符串模式展示五种计薪方式与各自范围', () => {
    const allTypesContent = JSON.stringify({
      ...JSON.parse(regexContent),
      salary: {
        ...JSON.parse(regexContent).salary,
        allowedTypes: [1, 2, 3, 4, 5],
        monthYuan: { low: 10000, high: 15000 },
        weekYuan: { low: 1000, high: 1200 },
        dayYuan: { low: 1000, high: 1200 },
        hourYuan: { low: 100, high: 500 }
      }
    })
    const wrapper = mount(FilterConditionViewer, { props: { content: allTypesContent } })
    const text = wrapper.text()
    expect(text).toContain('月薪 K、元/月、元/周、元/天、元/时')
    expect(text).toContain('10000-15000元/月')
    expect(text).toContain('1000-1200元/周')
    expect(text).toContain('1000-1200元/天')
    expect(text).toContain('100-500元/时')
  })

  it('内容不是合法 JSON 时原样展示，不崩溃', () => {
    const wrapper = mount(FilterConditionViewer, { props: { content: '{not-json' } })
    expect(wrapper.text()).toContain('{not-json')
  })

  it('原始 JSON 可展开查看', () => {
    const wrapper = mount(FilterConditionViewer, { props: { content } })
    expect(wrapper.find('details').text()).toContain('原始 JSON')
  })
})
