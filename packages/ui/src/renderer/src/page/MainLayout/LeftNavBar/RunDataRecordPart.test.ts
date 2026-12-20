import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import RunDataRecordPart from './RunDataRecordPart.vue'

const RouterLinkStub = { name: 'RouterLink', props: ['to'], template: '<a class="rl"><slot /></a>' }

function mountPart() {
  return mount(RunDataRecordPart, {
    global: {
      stubs: { RouterLink: RouterLinkStub }
    }
  })
}

describe('LeftNavBar/RunDataRecordPart', () => {
  it('渲染分组标题与五个运行数据入口', () => {
    const wrapper = mountPart()
    const text = wrapper.text()
    expect(text).toContain('运行数据')
    for (const label of ['开聊记录', '标记不合适记录', '职位库', 'BOSS库', '公司库']) {
      expect(text).toContain(label)
    }
  })

  it('每个入口指向正确的子路由', () => {
    const wrapper = mountPart()
    const targets = wrapper.findAllComponents(RouterLinkStub).map((c) => c.props('to'))
    expect(targets).toEqual([
      './StartChatRecord',
      './MarkAsNotSuitRecord',
      './JobLibrary',
      './BossLibrary',
      './CompanyLibrary'
    ])
  })
})
