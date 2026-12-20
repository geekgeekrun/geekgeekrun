import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import FlyingCompanyLogoList from './index.vue'

describe('FlyingCompanyLogoList', () => {
  it('渲染带栅格样式的容器', () => {
    const wrapper = mount(FlyingCompanyLogoList)
    const container = wrapper.find('.flying-company-logo-list-container')
    expect(container.exists()).toBe(true)
    const style = container.attributes('style') ?? ''
    // colCount=6, rowCount=4
    expect(style).toContain('grid-template-columns: repeat(6, 1fr)')
    expect(style).toContain('grid-template-rows: repeat(4, 1fr)')
  })

  it('挂载后向容器追加 rowCount*colCount(24) 张 logo 图片', async () => {
    const wrapper = mount(FlyingCompanyLogoList)
    // onMounted 内为异步：需等待 import.meta.glob 的多个 url loader 动态导入落定，
    // 这些导入跨多个事件循环，故轮询等待直到图片追加完成（上限约 2s）。
    let imgs = wrapper.element.querySelectorAll('img')
    for (let i = 0; i < 100 && imgs.length < 24; i++) {
      await flushPromises()
      await new Promise((r) => setTimeout(r, 20))
      imgs = wrapper.element.querySelectorAll('img')
    }
    expect(imgs.length).toBe(24)
    // 追加的图片均带 dot 动画类
    for (const img of Array.from(imgs)) {
      expect(img.classList.contains('dot')).toBe(true)
    }
    wrapper.unmount()
  })
})
