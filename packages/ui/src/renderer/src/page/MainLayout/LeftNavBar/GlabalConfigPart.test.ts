import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import GlabalConfigPart from './GlabalConfigPart.vue'

const invoke = vi.fn()
const send = vi.fn()
const openWizard = vi.fn()

const outdatedScan = {
  bundledVersion: '1.0.0',
  tools: [
    {
      id: 'trae-cn',
      label: 'Trae CN',
      toolInstalled: true,
      skillDir: 'C:/home/.trae-cn/skills',
      skillDirExists: true,
      status: 'outdated',
      installedVersion: '0.9.0',
      skills: []
    }
  ]
}

function mountPart(withUpdate: boolean) {
  invoke.mockImplementation((channel: string) => {
    if (channel === 'skill-installer:scan') {
      return Promise.resolve(withUpdate ? outdatedScan : { bundledVersion: '1.0.0', tools: [] })
    }
    return Promise.resolve(undefined)
  })
  return mount(GlabalConfigPart, {
    global: {
      plugins: [createPinia(), ElementPlus],
      stubs: {
        SkillInstallerDialog: {
          props: ['modelValue'],
          template: '<div v-if="modelValue" data-testid="skill-dialog-stub">dialog</div>'
        }
      }
    }
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  invoke.mockReset()
  send.mockReset()
  openWizard.mockReset()
  openWizard.mockResolvedValue({ completed: true })
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
  vi.stubGlobal('api', {
    autostart: {
      get: vi.fn().mockResolvedValue({ enabled: false, available: false, unavailableReason: null }),
      set: vi.fn()
    },
    oobe: { openWizard }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('GlabalConfigPart', () => {
  it('在全局设置中渲染「Skill 安装管理」入口', async () => {
    const wrapper = mountPart(false)
    await flushPromises()
    expect(wrapper.text()).toContain('Skill 安装管理')
    expect(wrapper.text()).not.toContain('NEW')
  })

  it('存在可升级 Skill 时入口显示 NEW', async () => {
    const wrapper = mountPart(true)
    await flushPromises()
    expect(wrapper.text()).toContain('Skill 安装管理')
    expect(wrapper.text()).toContain('NEW')
  })

  it('点击入口打开管理对话框', async () => {
    const wrapper = mountPart(false)
    await flushPromises()
    const entry = wrapper.findAll('a').find((a) => a.text().includes('Skill 安装管理'))
    await entry!.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="skill-dialog-stub"]').exists()).toBe(true)
  })

  it('点击「配置向导」打开独立向导窗口', async () => {
    const wrapper = mountPart(false)
    await flushPromises()
    const entry = wrapper.findAll('a').find((a) => a.text().includes('配置向导'))
    await entry!.trigger('click')
    await flushPromises()
    expect(openWizard).toHaveBeenCalledTimes(1)
  })
})
