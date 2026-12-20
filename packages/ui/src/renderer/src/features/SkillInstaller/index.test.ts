import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import type {
  SkillScanResult,
  SkillToolId,
  SkillToolStatus
} from '../../../../common/skillInstaller'
import SkillInstallerDialog from './index.vue'
import { gtagRenderer } from '@renderer/utils/gtag'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

const invoke = vi.fn()
const send = vi.fn()

function tool(
  id: SkillToolId,
  label: string,
  status: SkillToolStatus,
  installedVersion: string | null = null
) {
  const exists = status !== 'not-installed'
  const version = status === 'unknown' ? null : installedVersion
  return {
    id,
    label,
    toolInstalled: true,
    skillDir: `C:/home/${id}/skills`,
    skillDirExists: exists,
    status,
    installedVersion,
    skills: ['geekgeekrun'].map((name) => ({
      name,
      exists,
      version,
      managed: exists && status !== 'unknown'
    }))
  }
}

let currentScan: SkillScanResult

function resetScan(): void {
  currentScan = {
    bundledVersion: '1.0.0',
    tools: [
      tool('trae-cn', 'Trae CN', 'outdated', '0.9.0'),
      tool('qoder-cn', 'Qoder CN', 'installed', '1.0.0'),
      tool('openclaw', 'OpenClaw', 'not-installed', null),
      tool('claude', 'Claude', 'unknown', null)
    ]
  }
}

function setStatus(id: SkillToolId, status: SkillToolStatus, installedVersion: string | null): void {
  currentScan = {
    ...currentScan,
    tools: currentScan.tools.map((item) =>
      item.id === id ? { ...item, status, installedVersion } : item
    )
  }
}

function mountDialog() {
  return mount(SkillInstallerDialog, {
    props: { modelValue: false },
    global: {
      plugins: [createPinia(), ElementPlus],
      stubs: {
        ElDialog: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template:
            '<div v-if="modelValue"><button class="dialog-close" @click="$emit(\'update:modelValue\', false)">close</button><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
}

function rowButtons(wrapper: ReturnType<typeof mountDialog>, rowIndex: number) {
  const row = wrapper.findAll('tbody tr')[rowIndex]
  return row.findAll('button')
}

function buttonByText(wrapper: ReturnType<typeof mountDialog>, text: string) {
  return wrapper.findAll('button').find((button) => button.text() === text)
}

beforeEach(() => {
  setActivePinia(createPinia())
  resetScan()
  invoke.mockReset()
  send.mockReset()
  invoke.mockImplementation((channel: string, payload?: unknown) => {
    if (channel === 'skill-installer:scan') {
      return Promise.resolve(currentScan)
    }
    if (channel === 'skill-installer:install') {
      const body = payload as { toolIds: SkillToolId[] }
      for (const id of body.toolIds) {
        setStatus(id, 'installed', '1.0.0')
      }
      return Promise.resolve(
        body.toolIds.map((id) => ({
          toolId: id,
          label: id,
          action: 'install',
          status: 'success',
          previousVersion: null,
          version: '1.0.0'
        }))
      )
    }
    if (channel === 'skill-installer:open-dir') {
      return Promise.resolve({ ok: true })
    }
    if (channel === 'skill-installer:delete') {
      const body = payload as SkillToolId[]
      for (const id of body) {
        setStatus(id, 'not-installed', null)
      }
      return Promise.resolve(
        body.map((id) => ({ toolId: id, label: id, status: 'success' }))
      )
    }
    return Promise.resolve(undefined)
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('SkillInstallerDialog', () => {
  it('表格展示状态与行内操作', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('可升级 v0.9.0 → v1.0.0')
    expect(text).toContain('已安装 v1.0.0')
    expect(text).toContain('未安装')
    expect(text).toContain('未识别')

    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_scan_finished',
      expect.objectContaining({
        scene: 'skill-installer',
        tool_count: 4,
        installed_count: 1,
        outdated_count: 1,
        not_installed_count: 1,
        unknown_count: 1,
        app_outdated_count: 0
      })
    )

    expect(rowButtons(wrapper, 0).map((b) => b.text())).toEqual([
      '打开Skill目录',
      '升级',
      '删除'
    ])
    expect(rowButtons(wrapper, 1).map((b) => b.text())).toEqual([
      '打开Skill目录',
      '重装',
      '删除'
    ])
    expect(rowButtons(wrapper, 2).map((b) => b.text())).toEqual(['安装'])
    expect(rowButtons(wrapper, 3).map((b) => b.text())).toEqual([
      '打开Skill目录',
      '安装',
      '删除'
    ])
  })

  it('打开Skill目录调用 IPC；失败时提示错误', async () => {
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 0)[0].trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('skill-installer:open-dir', 'trae-cn')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_open_dir_clicked',
      expect.objectContaining({ scene: 'skill-installer', tool_id: 'trae-cn', ok: true })
    )

    invoke.mockImplementation((channel: string) => {
      if (channel === 'skill-installer:scan') return Promise.resolve(currentScan)
      if (channel === 'skill-installer:open-dir') {
        return Promise.resolve({ ok: false, error: 'Skill 目录不存在' })
      }
      return Promise.resolve(undefined)
    })
    await rowButtons(wrapper, 0)[0].trigger('click')
    await flushPromises()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Skill 目录不存在'))
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_open_dir_clicked',
      expect.objectContaining({ tool_id: 'trae-cn', ok: false })
    )
  })

  it('扫描失败上报 scan_failed', async () => {
    invoke.mockRejectedValue(new Error('scan boom'))
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_scan_failed',
      expect.objectContaining({ scene: 'skill-installer', error_code: 'scan_failed' })
    )
  })

  it('未安装但 Skill 目录存在时也显示打开目录', async () => {
    currentScan = {
      ...currentScan,
      tools: currentScan.tools.map((item) =>
        item.id === 'openclaw' ? { ...item, skillDirExists: true } : item
      )
    }
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    expect(rowButtons(wrapper, 2).map((b) => b.text())).toEqual([
      '打开Skill目录',
      '安装'
    ])
  })

  it('未安装行安装中也能打开目录', async () => {
    let resolveInstall: ((value: unknown) => void) | null = null
    invoke.mockImplementation((channel: string) => {
      if (channel === 'skill-installer:scan') return Promise.resolve(currentScan)
      if (channel === 'skill-installer:install') {
        return new Promise((resolve) => {
          resolveInstall = resolve
        })
      }
      return Promise.resolve(undefined)
    })

    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 2)[0].trigger('click') // OpenClaw：未安装 → 安装
    await flushPromises()

    expect(wrapper.text()).toContain('正在安装')
    expect(rowButtons(wrapper, 2).map((b) => b.text())).toContain('打开Skill目录')

    resolveInstall?.([])
    await flushPromises()
  })

  it('升级与重装通过 IPC 执行，重装带 force 标记', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 0)[1].trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('skill-installer:install', {
      toolIds: ['trae-cn'],
      forceToolIds: [],
      allowDowngradeIds: []
    })

    await rowButtons(wrapper, 1)[1].trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('skill-installer:install', {
      toolIds: ['qoder-cn'],
      forceToolIds: ['qoder-cn'],
      allowDowngradeIds: []
    })

    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_action_clicked',
      expect.objectContaining({
        scene: 'skill-installer',
        action: 'install',
        tool_id: 'trae-cn',
        status: 'outdated'
      })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_action_finished',
      expect.objectContaining({ action: 'install', tool_id: 'trae-cn', ok: true })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_action_clicked',
      expect.objectContaining({ action: 'reinstall', tool_id: 'qoder-cn' })
    )
  })

  it('未识别工具安装前需要确认', async () => {
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 3)[1].trigger('click')
    await flushPromises()

    expect(confirm).toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledWith('skill-installer:install', {
      toolIds: ['claude'],
      forceToolIds: [],
      allowDowngradeIds: []
    })
  })

  it('表头支持全选/全不选与中间态', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    let inputs = wrapper.findAll('input[type="checkbox"]')
    await inputs[0].setValue(true)
    await flushPromises()
    inputs = wrapper.findAll('input[type="checkbox"]')
    for (const input of inputs.slice(1)) {
      expect(input.element.checked).toBe(true)
    }

    await inputs[0].setValue(false)
    await flushPromises()
    inputs = wrapper.findAll('input[type="checkbox"]')
    for (const input of inputs.slice(1)) {
      expect(input.element.checked).toBe(false)
    }

    await inputs[0].setValue(true)
    await flushPromises()
    inputs = wrapper.findAll('input[type="checkbox"]')
    await inputs[1].setValue(false)
    await flushPromises()
    inputs = wrapper.findAll('input[type="checkbox"]')
    expect(inputs[0].element.indeterminate).toBe(true)
  })

  it('安装/删除成功与失败使用 toast 提示', async () => {
    const success = vi.spyOn(ElMessage, 'success').mockImplementation(() => undefined as never)
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 0)[1].trigger('click')
    await flushPromises()
    expect(success).toHaveBeenCalledWith(expect.stringContaining('安装成功'))

    invoke.mockImplementation((channel: string, payload?: unknown) => {
      if (channel === 'skill-installer:scan') return Promise.resolve(currentScan)
      if (channel === 'skill-installer:install') {
        const body = payload as { toolIds: SkillToolId[] }
        return Promise.resolve(
          body.toolIds.map((id) => ({
            toolId: id,
            label: id,
            action: 'install',
            status: 'failed',
            previousVersion: null,
            version: '1.0.0',
            error: '模拟失败'
          }))
        )
      }
      return Promise.resolve(undefined)
    })
    await rowButtons(wrapper, 0)[1].trigger('click')
    await flushPromises()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('模拟失败'))
  })

  it('删除成功使用 success toast', async () => {
    const success = vi.spyOn(ElMessage, 'success').mockImplementation(() => undefined as never)
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 1)[2].trigger('click')
    await flushPromises()
    expect(success).toHaveBeenCalledWith(expect.stringContaining('删除成功'))
  })

  it('批量部分成功时用 error toast 汇总成功/失败数量', async () => {
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    invoke.mockImplementation((channel: string, payload?: unknown) => {
      if (channel === 'skill-installer:scan') return Promise.resolve(currentScan)
      if (channel === 'skill-installer:install') {
        const body = payload as { toolIds: SkillToolId[] }
        return Promise.resolve(
          body.toolIds.map((id) => ({
            toolId: id,
            label: id,
            action: 'install',
            status: id === 'qoder-cn' ? 'success' : 'failed',
            previousVersion: null,
            version: '1.0.0',
            ...(id === 'qoder-cn' ? {} : { error: '模拟失败' })
          }))
        )
      }
      if (channel === 'skill-installer:open-dir') return Promise.resolve({ ok: true })
      return Promise.resolve(undefined)
    })

    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    const inputs = wrapper.findAll('input[type="checkbox"]')
    await inputs[2].setValue(true) // Qoder CN
    await inputs[3].setValue(true) // OpenClaw
    await buttonByText(wrapper, '一键安装/重装/升级')!.trigger('click')
    await flushPromises()

    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('批量安装：成功 1 个，失败 1 个')
    )
  })

  it('批量安装按状态区分 force，并清空勾选', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    const inputs = wrapper.findAll('input[type="checkbox"]')
    await inputs[2].setValue(true) // Qoder CN：已安装 → 重装
    await inputs[3].setValue(true) // OpenClaw：未安装 → 安装

    await buttonByText(wrapper, '一键安装/重装/升级')!.trigger('click')
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('skill-installer:install', {
      toolIds: ['qoder-cn'],
      forceToolIds: ['qoder-cn'],
      allowDowngradeIds: []
    })
    expect(invoke).toHaveBeenCalledWith('skill-installer:install', {
      toolIds: ['openclaw'],
      forceToolIds: [],
      allowDowngradeIds: []
    })
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_batch_action_clicked',
      expect.objectContaining({ scene: 'skill-installer', action: 'install', tool_count: 2 })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_batch_action_finished',
      expect.objectContaining({
        scene: 'skill-installer',
        action: 'install',
        total: 2,
        success: expect.any(Number),
        failed: expect.any(Number)
      })
    )
  })

  it('删除已安装工具与未识别工具（未识别需确认）', async () => {
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 1)[2].trigger('click') // Qoder CN 删除
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('skill-installer:delete', ['qoder-cn'])

    await rowButtons(wrapper, 3)[2].trigger('click') // Claude 删除
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledWith('skill-installer:delete', ['claude'])
  })

  it('本地版本更高时提供下载新版应用与降级覆盖，降级需确认', async () => {
    setStatus('trae-cn', 'appOutdated', '2.0.0')
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    expect(wrapper.text()).toContain('本地版本更高 v2.0.0（应用过旧）')
    expect(rowButtons(wrapper, 0).map((b) => b.text())).toEqual([
      '打开Skill目录',
      '下载新版应用',
      '降级覆盖',
      '删除'
    ])

    await rowButtons(wrapper, 0)[1].trigger('click')
    expect(send).toHaveBeenCalledWith(
      'open-external-link',
      'https://github.com/geekgeekrun/geekgeekrun/releases/latest'
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'skill_installer_release_page_clicked',
      expect.objectContaining({ scene: 'skill-installer', tool_id: 'trae-cn' })
    )

    await rowButtons(wrapper, 0)[2].trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledWith('skill-installer:install', {
      toolIds: ['trae-cn'],
      forceToolIds: [],
      allowDowngradeIds: ['trae-cn']
    })
  })

  it('批量安装跳过本地版本更高的工具并提示', async () => {
    setStatus('trae-cn', 'appOutdated', '2.0.0')
    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    const inputs = wrapper.findAll('input[type="checkbox"]')
    await inputs[1].setValue(true) // Trae CN：appOutdated → 跳过
    await inputs[3].setValue(true) // OpenClaw：未安装

    await buttonByText(wrapper, '一键安装/重装/升级')!.trigger('click')
    await flushPromises()

    const installs = invoke.mock.calls.filter((call) => call[0] === 'skill-installer:install')
    expect(installs).toHaveLength(1)
    expect(installs[0][1]).toMatchObject({ toolIds: ['openclaw'] })
  })

  it('操作中显示正在安装并禁用其它操作', async () => {
    let resolveInstall: ((value: unknown) => void) | null = null
    invoke.mockImplementation((channel: string) => {
      if (channel === 'skill-installer:scan') {
        return Promise.resolve(currentScan)
      }
      if (channel === 'skill-installer:install') {
        return new Promise((resolve) => {
          resolveInstall = resolve
        })
      }
      return Promise.resolve(undefined)
    })

    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 0)[1].trigger('click')
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('正在安装')
    // 其它行操作被禁用（单飞）
    const disabledButtons = rowButtons(wrapper, 1).filter(
      (button) => button.attributes('disabled') !== undefined
    )
    expect(disabledButtons.length).toBe(2)

    resolveInstall?.([])
    await flushPromises()
  })

  it('操作中关闭对话框会取消剩余操作', async () => {
    let resolveInstall: ((value: unknown) => void) | null = null
    invoke.mockImplementation((channel: string) => {
      if (channel === 'skill-installer:scan') {
        return Promise.resolve(currentScan)
      }
      if (channel === 'skill-installer:install') {
        return new Promise((resolve) => {
          resolveInstall = resolve
        })
      }
      return Promise.resolve(undefined)
    })

    const wrapper = mountDialog()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    await rowButtons(wrapper, 0)[1].trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('正在安装')

    await wrapper.find('.dialog-close').trigger('click')
    expect(send).toHaveBeenCalledWith('skill-installer:cancel')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])

    resolveInstall?.([])
    await flushPromises()
  })
})
