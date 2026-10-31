import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import GlobalConfigPart from './GlabalConfigPart.vue'

const invoke = vi.fn()
const send = vi.fn()

const ElTooltipStub = {
  name: 'ElTooltip',
  template: '<span class="el-tooltip-stub"><slot /><slot name="content" /></span>'
}

function mountPart() {
  return mount(GlobalConfigPart, {
    global: {
      plugins: [ElementPlus],
      stubs: { ElTooltip: ElTooltipStub }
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
})

describe('LeftNavBar/GlabalConfigPart', () => {
  it('渲染分组标题与两个入口', () => {
    const wrapper = mountPart()
    const text = wrapper.text()
    expect(text).toContain('全局设置')
    expect(text).toContain('编辑浏览器偏好')
    expect(text).toContain('配置大语言模型')
    expect(text).not.toContain('公共职位筛选条件')
  })

  it('点击“编辑浏览器偏好”调用 config-with-browser-assistant', async () => {
    const wrapper = mountPart()
    const link = wrapper.findAll('a').find((a) => a.text().includes('编辑浏览器偏好'))
    await link!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('config-with-browser-assistant')
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'browser_setting_clicked' })
    )
  })

  it('点击“配置大语言模型”调用 llm-config', async () => {
    const wrapper = mountPart()
    const link = wrapper.findAll('a').find((a) => a.text().includes('配置大语言模型'))
    await link!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('llm-config')
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'config_llm_clicked' })
    )
  })
})
