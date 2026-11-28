import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import type { SkillScanResult } from '../../../../common/skillInstaller'
import SkillInstallerDialog from './index.vue'

const invoke = vi.fn()
const send = vi.fn()

const scanResult: SkillScanResult = {
  bundledVersion: '1.0.0',
  tools: [
    {
      id: 'trae-cn',
      label: 'Trae CN',
      toolInstalled: true,
      skillDir: 'C:/home/.trae-cn/skills',
      status: 'outdated',
      installedVersion: '0.9.0',
      skills: []
    },
    {
      id: 'qoder-cn',
      label: 'Qoder CN',
      toolInstalled: true,
      skillDir: 'C:/home/.qoder-cn/skills',
      status: 'installed',
      installedVersion: '1.0.0',
      skills: []
    },
    {
      id: 'openclaw',
      label: 'OpenClaw',
      toolInstalled: true,
      skillDir: 'C:/home/.openclaw/skills',
      status: 'not-installed',
      installedVersion: null,
      skills: []
    }
  ]
}

const installResults = [
  {
    toolId: 'trae-cn',
    label: 'Trae CN',
    action: 'upgrade',
    status: 'success',
    previousVersion: '0.9.0',
    version: '1.0.0'
  },
  {
    toolId: 'openclaw',
    label: 'OpenClaw',
    action: 'install',
    status: 'success',
    previousVersion: null,
    version: '1.0.0'
  }
]

/** 项目里已有的测试约定：用轻量 ElDialog 桩把内容渲染在 wrapper 内 */
function mountDialog() {
  return mount(SkillInstallerDialog, {
    props: { modelValue: false },
    global: {
      plugins: [createPinia(), ElementPlus],
      stubs: {
        ElDialog: {
          props: ['modelValue'],
          template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  invoke.mockReset()
  send.mockReset()
  invoke.mockImplementation((channel: string) => {
    if (channel === 'skill-installer:scan') {
      return Promise.resolve(scanResult)
    }
    if (channel === 'skill-installer:install') {
      return Promise.resolve(installResults)
    }
    return Promise.resolve(undefined)
  })
  vi.stubGlobal('electron', {
    ipcRenderer: { invoke, send, on: vi.fn(), removeListener: vi.fn() }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SkillInstallerDialog', () => {
  it('打开时扫描并展示状态：已安装/可升级勾选禁用，未安装可勾选', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('Trae CN')
    expect(text).toContain('可升级 v0.9.0 → v1.0.0')
    expect(text).toContain('NEW')
    expect(text).toContain('Qoder CN')
    expect(text).toContain('已安装 v1.0.0')
    expect(text).toContain('OpenClaw')

    const checkboxes = wrapper.findAll('.el-checkbox')
    expect(checkboxes.length).toBe(3)
    // Trae CN / Qoder CN 已勾选且禁用；OpenClaw 可勾选
    expect(checkboxes[0].classes()).toContain('is-checked')
    expect(checkboxes[0].classes()).toContain('is-disabled')
    expect(checkboxes[1].classes()).toContain('is-disabled')
    expect(checkboxes[2].classes()).not.toContain('is-disabled')
    expect(checkboxes[2].classes()).not.toContain('is-checked')
  })

  it('确认后执行安装并展示结果分组', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    // 勾选未安装的 OpenClaw 后确认
    const inputs = wrapper.findAll('input[type="checkbox"]')
    await inputs[2].setValue(true)
    const confirm = wrapper.findAll('button').find((button) => button.text() === '确认')
    await confirm!.trigger('click')
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('skill-installer:install', [
      'trae-cn',
      'qoder-cn',
      'openclaw'
    ])
    const text = wrapper.text()
    expect(text).toContain('升级成功：Trae CN')
    expect(text).toContain('安装成功：OpenClaw')
  })
})
