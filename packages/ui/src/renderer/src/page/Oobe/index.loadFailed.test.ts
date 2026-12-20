import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { gtagRenderer } from '@renderer/utils/gtag'
import Oobe from './index.vue'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

const getInitialState = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
  getInitialState.mockRejectedValue(new Error('init boom'))
  vi.stubGlobal('api', {
    oobe: {
      getInitialState,
      setCurrentScreen: vi.fn(),
      setCloseGuard: vi.fn(),
      onCloseRequested: vi.fn(() => () => {}),
      closeWizard: vi.fn(),
      exitApp: vi.fn()
    }
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke: vi.fn().mockResolvedValue(undefined) } })
})

describe('OOBE 页面加载失败埋点', () => {
  it('初始化状态读取失败时上报 oobe_wizard_load_failed 并展示错误态', async () => {
    const wrapper = shallowMount(Oobe, {
      global: {
        plugins: [ElementPlus],
        stubs: { Transition: false }
      }
    })
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_wizard_load_failed',
      expect.objectContaining({ scene: 'oobe', error_code: 'init_failed' })
    )
    expect(wrapper.text()).toContain('init boom')
    wrapper.unmount()
  })
})
