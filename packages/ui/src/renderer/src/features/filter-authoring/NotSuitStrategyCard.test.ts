import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import NotSuitStrategyCard from './NotSuitStrategyCard.vue'

function mountCard(form: Record<string, any> = {}, commonConfig: Record<string, any> = {}) {
  return mount(NotSuitStrategyCard, {
    props: { form, commonConfig },
    global: { plugins: [ElementPlus] }
  })
}

describe('NotSuitStrategyCard', () => {
  it('按已启用条件展示策略，不相关策略不渲染', () => {
    const wrapper = mountCard({
      expectCityList: ['北京'],
      expectSalaryLow: 20,
      expectWorkExpList: ['3-5年'],
      blockCompanyNameRegExpStr: '外包',
      markAsNotActiveSelectedTimeRange: 5,
      jobNotMatchStrategy: 1
    })
    expect(wrapper.text()).toContain('工作地')
    expect(wrapper.text()).toContain('薪资')
    expect(wrapper.text()).toContain('工作经验')
    expect(wrapper.text()).toContain('屏蔽公司')
    expect(wrapper.text()).toContain('活跃度')
    expect(wrapper.text()).toContain('当前职位名称/类型/描述')
  })

  it('公共配置生效时据此展示策略', () => {
    const wrapper = mountCard(
      {
        fieldsForUseCommonConfig: { city: true, salary: true, workExp: true, blockCompanyNameRegExpStr: true }
      },
      {
        expectCityList: ['上海'],
        expectSalaryLow: 30,
        expectWorkExpList: ['5-10年'],
        blockCompanyNameRegExpStr: '驻场'
      }
    )
    expect(wrapper.text()).toContain('工作地')
    expect(wrapper.text()).toContain('薪资')
    expect(wrapper.text()).toContain('工作经验')
    expect(wrapper.text()).toContain('屏蔽公司')
  })

  it('没有条件时不展示对应策略，但保留详情策略', () => {
    const wrapper = mountCard({})
    expect(wrapper.text()).not.toContain('工作地')
    expect(wrapper.text()).not.toContain('薪资')
    expect(wrapper.text()).not.toContain('工作经验')
    expect(wrapper.text()).toContain('当前职位名称/类型/描述')
  })
})
