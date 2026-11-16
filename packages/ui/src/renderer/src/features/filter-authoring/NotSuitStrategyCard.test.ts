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

  it('六类条件各占一行，顺序固定', () => {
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
    expect(wrapper.text()).toContain('标记不合适针对的职位范围：')
    expect(wrapper.text()).not.toContain('不合适时怎么办')
  })

  it('未设置条件时仍展示该行，下拉置空并禁用', () => {
    const wrapper = mountCard({ expectSalaryTypeList: [1, 2, 3, 4, 5] })
    const selectGroups = wrapper
      .findAll('.not-suit-strategy-item')
      .map((row) => row.findAllComponents({ name: 'ElSelect' }))
    expect(selectGroups).toHaveLength(6)
    // 屏蔽公司 / 职位详情 / 活跃度没有范围列，各只有一个下拉
    expect(selectGroups[0]).toHaveLength(1)
    expect(selectGroups[4]).toHaveLength(1)
    expect(selectGroups[5]).toHaveLength(1)
    for (const selects of selectGroups) {
      expect(selects[0].props('disabled')).toBe(true)
      expect(selects[0].props('modelValue')).toBeUndefined()
    }
    // 工作地/薪资/工作经验有范围列；未设置条件时同样禁用且为空
    for (const index of [1, 2, 3]) {
      expect(selectGroups[index]).toHaveLength(2)
      expect(selectGroups[index][1].props('disabled')).toBe(true)
      expect(selectGroups[index][1].props('modelValue')).toBeUndefined()
    }
  })

  it('默认只勾选月薪 K 时，薪资行可用（类型门槛生效）', () => {
    const wrapper = mountCard({})
    const salarySelects = wrapper
      .findAll('.not-suit-strategy-item')[2]
      .findAllComponents({ name: 'ElSelect' })
    expect(salarySelects[0].props('disabled')).toBe(false)
  })

  it('条件已设置时，右侧范围只在标记策略下可用', async () => {
    const form = {
      expectCityList: ['北京'],
      expectCityNotMatchStrategy: 3,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1
    }
    const wrapper = mountCard(form)
    const citySelects = () =>
      wrapper.findAll('.not-suit-strategy-item')[1].findAllComponents({ name: 'ElSelect' })
    expect(citySelects()).toHaveLength(2)
    expect(citySelects()[0].props('disabled')).toBe(false)
    expect(citySelects()[1].props('disabled')).toBe(true)
    expect(citySelects()[1].props('modelValue')).toBeUndefined()

    form.expectCityNotMatchStrategy = 1
    await wrapper.setProps({ form: { ...form } })
    expect(citySelects()[1].props('disabled')).toBe(false)
    expect(citySelects()[1].props('modelValue')).toBe(1)
  })
})
