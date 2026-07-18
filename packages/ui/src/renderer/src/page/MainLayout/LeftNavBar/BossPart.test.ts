import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import BossPart from './BossPart.vue'

const invoke = vi.fn()
const send = vi.fn()

const RouterLinkStub = { name: 'RouterLink', props: ['to'], template: '<a class="rl"><slot /></a>' }
const ElTooltipStub = {
  name: 'ElTooltip',
  template: '<span class="el-tooltip-stub"><slot /><slot name="content" /></span>'
}

function mountPart() {
  return mount(BossPart, {
    global: {
      plugins: [ElementPlus],
      stubs: { RouterLink: RouterLinkStub, ElTooltip: ElTooltipStub }
    }
  })
}

beforeEach(() => {
  invoke.mockReset()
  send.mockReset()
  invoke.mockResolvedValue(undefined)
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('LeftNavBar/BossPart', () => {
  it('渲染分组标题与四个入口', () => {
    const wrapper = mountPart()
    const text = wrapper.text()
    expect(text).toContain('逛BOSS')
    expect(text).toContain('自动开聊')
    expect(text).toContain('已读不回自动复聊')
    expect(text).toContain('编辑登录凭据')
    expect(text).toContain('手动逛')
  })

  it('路由入口指向正确的目标', () => {
    const wrapper = mountPart()
    const targets = wrapper
      .findAllComponents(RouterLinkStub)
      .map((c) => c.props('to'))
    expect(targets).toContain('./GeekAutoStartChatWithBoss')
    expect(targets).toContain('./ReadNoReplyReminder')
  })

  it('点击“编辑登录凭据”调用 login-with-cookie-assistant 并提示成功', async () => {
    const wrapper = mountPart()
    const link = wrapper.findAll('a').find((a) => a.text().includes('编辑登录凭据'))
    await link!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('login-with-cookie-assistant')
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'launch_login_clicked' })
    )
  })

  it('点击“手动逛”以 BOSS cookie 打开直聘首页（debounce leading 立即触发）', async () => {
    const wrapper = mountPart()
    const link = wrapper.findAll('a').find((a) => a.text().includes('手动逛'))
    await link!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('open-site-with-boss-cookie', {
      url: 'https://www.zhipin.com/'
    })
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'launch_boss_site_clicked' })
    )
  })
})
