import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import NotSuitStrategyCard from './NotSuitStrategyCard.vue'

function mountCard(form: Record<string, any> = {}) {
  return mount(NotSuitStrategyCard, {
    props: { form },
    global: { plugins: [ElementPlus] }
  })
}

describe('NotSuitStrategyCard', () => {
  it('标题为「不合适职位处理方式」，且不是独立卡片', () => {
    const wrapper = mountCard({})
    expect(wrapper.find('.not-suit-strategy-section').exists()).toBe(true)
    expect(wrapper.text()).toContain('不合适职位处理方式')
    expect(wrapper.find('.el-card').exists()).toBe(false)
  })

  it('按已启用条件每行展示一类策略，顺序固定', () => {
    const wrapper = mountCard({
      blockCompanyNameRegExpStr: '外包',
      expectCityList: ['北京'],
      expectSalaryLow: 20,
      expectWorkExpList: ['3-5年'],
      expectJobNameRegExpStr: '前端',
      markAsNotActiveSelectedTimeRange: 5
    })
    const rows = wrapper.findAll('.not-suit-strategy-item').map((item) => item.text())
    expect(rows[0]).toContain('当前职位公司名命中屏蔽公司正则时')
    expect(rows[1]).toContain('当前职位工作地与选择的工作地不匹配时')
    expect(rows[2]).toContain('当前职位薪资与期望薪资不匹配时')
    expect(rows[3]).toContain('当前职位工作经验与期望经验不匹配时')
    expect(rows[4]).toContain('当前职位名称/类型/描述不符合投递条件时')
    expect(rows[5]).toContain('当前职位活跃度在所选范围内')
    expect(wrapper.text()).toContain('不合适时怎么办')
    expect(wrapper.text()).toContain('标记不合适针对的职位范围')
  })

  it('没有对应筛选条件时不展示该行，职位详情也不再无条件保留', () => {
    const wrapper = mountCard({})
    expect(wrapper.findAll('.not-suit-strategy-item')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('当前职位工作地')
    expect(wrapper.text()).not.toContain('当前职位薪资')
    expect(wrapper.text()).not.toContain('当前职位工作经验')
    expect(wrapper.text()).not.toContain('当前职位名称/类型/描述')
  })

  it('只有标记类策略才展示标注范围，跳过类右侧留空', async () => {
    const form = {
      expectCityList: ['北京'],
      expectCityNotMatchStrategy: 3,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1
    }
    const wrapper = mountCard(form)
    const cityRow = () =>
      wrapper
        .findAll('.not-suit-strategy-item')
        .find((item) => item.text().includes('当前职位工作地'))!
    expect(cityRow().findAll('.el-select')).toHaveLength(1)

    form.expectCityNotMatchStrategy = 1
    await wrapper.setProps({ form: { ...form } })
    expect(cityRow().findAll('.el-select')).toHaveLength(2)
  })
})
