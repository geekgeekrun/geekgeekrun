import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FilterStatusDot from './FilterStatusDot.vue'

function mountDot(props: Record<string, unknown> = {}) {
  return mount(FilterStatusDot, { props: { status: 'idle', ...props } })
}

describe('FilterStatusDot', () => {
  it('按状态给出对应的类名与 data-status', () => {
    for (const [status, className] of [
      ['idle', 'is-idle'],
      ['active', 'is-active'],
      ['error', 'is-error']
    ] as const) {
      const dot = mountDot({ status }).find('.filter-status-dot')
      expect(dot.classes()).toContain(className)
      expect(dot.attributes('data-status')).toBe(status)
    }
  })

  it('提示文案说明状态与「双击恢复初始值」', () => {
    const dot = mountDot({ status: 'error' }).find('.filter-status-dot')
    expect(dot.attributes('title')).toBe('有误，需要修正（双击恢复初始值）')
    expect(dot.attributes('aria-label')).toBe('筛选条件：有误，需要修正')
  })

  it('恢复动作可按筛选项改写提示', () => {
    const dot = mountDot({ status: 'active', resetHint: '双击清空' }).find('.filter-status-dot')
    expect(dot.attributes('title')).toBe('生效中（双击清空）')
  })

  it('双击圆点、回车都能触发 reset', async () => {
    const wrapper = mountDot()
    const dot = wrapper.find('.filter-status-dot')
    await dot.trigger('dblclick')
    await dot.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('reset')).toHaveLength(2)
  })

  it('testId 落到圆点上，供 E2E 定位', () => {
    const dot = mountDot({ testId: 'filter-status-expectCityList' }).find('.filter-status-dot')
    expect(dot.attributes('data-testid')).toBe('filter-status-expectCityList')
  })
})
