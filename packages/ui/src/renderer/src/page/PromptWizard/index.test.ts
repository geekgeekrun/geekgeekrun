import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'

const gtagRenderer = vi.hoisted(() => vi.fn())
vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer }))

import PromptWizard from './index.vue'
import PromptWizardPanel from '@renderer/features/filter-authoring/PromptWizardPanel.vue'

const getParams = vi.fn()
const finish = vi.fn()
const cancel = vi.fn()

const CityChooserStub = {
  name: 'CityChooser',
  props: { modelValue: { type: Array, default: null }, multiple: { type: Boolean, default: true } },
  emits: ['update:modelValue'],
  template: '<div class="city-chooser-stub"><slot :model-value="modelValue" :show-dialog="() => {}" :clear-value="() => $emit(\'update:modelValue\', [])" /></div>'
}

function mountPage() {
  return mount(PromptWizard, {
    global: {
      plugins: [ElementPlus],
      stubs: { CityChooser: CityChooserStub, Teleport: true }
    }
  })
}

beforeEach(() => {
  gtagRenderer.mockClear()
  getParams.mockReset()
  finish.mockReset().mockResolvedValue(true)
  cancel.mockReset().mockResolvedValue(true)
  vi.stubGlobal('api', {
    promptWizard: { getParams, finish, cancel }
  })
})

describe('PromptWizard 页面埋点', () => {
  it('步骤变化上报 step_changed，完成时上报 finished 并带 purpose', async () => {
    getParams.mockResolvedValue({
      showCompanyDescription: true,
      initialNotSuitConfig: {},
      initialActiveRange: 0
    })
    const wrapper = mountPage()
    await flushPromises()
    const panel = wrapper.findComponent(PromptWizardPanel)
    const nextButton = wrapper.findAll('button').find((b) => b.text() === '下一步')!
    await nextButton.trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_wizard_step_changed',
      expect.objectContaining({ scene: 'prompt-wizard', purpose: 'prompt', step: 1 })
    )
    await (panel.vm as any).finish()
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_wizard_finished',
      expect.objectContaining({ scene: 'prompt-wizard', purpose: 'prompt' })
    )
    expect(finish).toHaveBeenCalledTimes(1)
  })

  it('rule 场景取消上报 cancelled 并带当前步骤；窗口直接关闭时卸载也会上报', async () => {
    getParams.mockResolvedValue({
      showCompanyDescription: false,
      initialNotSuitConfig: {},
      initialActiveRange: 0
    })
    const wrapper = mountPage()
    await flushPromises()
    const cancelButton = wrapper.findAll('button').find((b) => b.text() === '取消')!
    await cancelButton.trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_wizard_cancelled',
      expect.objectContaining({ scene: 'prompt-wizard', purpose: 'rule', step: 0 })
    )
    expect(cancel).toHaveBeenCalledTimes(1)
    wrapper.unmount()

    // 未点完成/取消直接关闭窗口（卸载）也补一条 cancelled
    gtagRenderer.mockClear()
    const wrapper2 = mountPage()
    await flushPromises()
    wrapper2.unmount()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_wizard_cancelled',
      expect.objectContaining({ purpose: 'rule' })
    )
  })

  it('未取到参数时不产生事件', async () => {
    getParams.mockReturnValue(new Promise(() => {}))
    const wrapper = mountPage()
    wrapper.unmount()
    expect(gtagRenderer).not.toHaveBeenCalled()
  })
})
