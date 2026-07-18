import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import TextDiff from './TextDiff.vue'

describe('TextDiff.vue', () => {
  it('内容相同时不渲染 del/ins，仅有未变更文本', () => {
    const wrapper = mount(TextDiff, { props: { a: 'same text', b: 'same text' } })
    expect(wrapper.find('del').exists()).toBe(false)
    expect(wrapper.find('ins').exists()).toBe(false)
    expect(wrapper.text()).toContain('same text')
  })

  it('存在差异时渲染删除（del）与新增（ins）片段', () => {
    const wrapper = mount(TextDiff, { props: { a: 'foo', b: 'bar' } })
    const del = wrapper.find('del')
    const ins = wrapper.find('ins')
    expect(del.exists()).toBe(true)
    expect(ins.exists()).toBe(true)
    expect(del.text()).toContain('foo')
    expect(ins.text()).toContain('bar')
  })

  it('删除片段渲染在新增片段之前（交换逻辑）', () => {
    const wrapper = mount(TextDiff, { props: { a: 'foo', b: 'bar' } })
    const html = wrapper.html()
    expect(html.indexOf('<del')).toBeLessThan(html.indexOf('<ins'))
  })

  it('默认 props 为空字符串时不抛错且无差异标记', () => {
    const wrapper = mount(TextDiff)
    expect(wrapper.find('del').exists()).toBe(false)
    expect(wrapper.find('ins').exists()).toBe(false)
  })

  it('保留公共前缀，仅对变化部分标记', () => {
    const wrapper = mount(TextDiff, { props: { a: 'hello world', b: 'hello there' } })
    // 公共部分 "hello " 应存在于普通文本
    expect(wrapper.text()).toContain('hello')
    expect(wrapper.find('del').text()).toContain('world')
    expect(wrapper.find('ins').text()).toContain('there')
  })

  it('props 变更后 diff 结果响应式更新', async () => {
    const wrapper = mount(TextDiff, { props: { a: 'abc', b: 'abc' } })
    expect(wrapper.find('ins').exists()).toBe(false)
    await wrapper.setProps({ b: 'abcd' })
    expect(wrapper.find('ins').exists()).toBe(true)
  })
})
