import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FilterStatusRow from './FilterStatusRow.vue'

function mountRow() {
  return mount(FilterStatusRow, {
    slots: {
      head: '<div class="head-slot">标题</div>',
      default: '<div class="body-slot">控件</div>'
    }
  })
}

describe('FilterStatusRow', () => {
  it('标题直接落在行内，控件落在缩进容器里', () => {
    const wrapper = mountRow()
    expect(wrapper.find('.filter-status-row > .head-slot').exists()).toBe(true)
    expect(wrapper.find('.filter-status-row__body > .body-slot').exists()).toBe(true)
  })
})
