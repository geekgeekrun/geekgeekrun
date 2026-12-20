import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { gtagRenderer } from '@renderer/utils/gtag'
import { useOobeStore } from '../store'
import StepLlmIntent from './StepLlmIntent.vue'
import StepBossLogin from './StepBossLogin.vue'
import StepBrowser from './StepBrowser.vue'
import StepLlmConfig from './StepLlmConfig.vue'
import StepSearch from './StepSearch.vue'
import StepReview from './StepReview.vue'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

const oobe = {
  detectBrowser: vi.fn(),
  saveBrowser: vi.fn(),
  downloadBrowser: vi.fn(),
  startLogin: vi.fn(),
  testLlmConfig: vi.fn(),
  saveLlmConfig: vi.fn(),
  overwriteLlmConfig: vi.fn(),
  openLlmConfigWindow: vi.fn(),
  complete: vi.fn(),
  saveCompleteConfig: vi.fn(),
  getPreviousBossConfig: vi.fn()
}

const filterAuthoring = {
  buildPrompt: vi.fn(),
  cancelBuildPrompt: vi.fn(),
  generateSearchConditions: vi.fn()
}

function mountStep(
  component: any,
  init: Record<string, unknown> = {},
  stubs: Record<string, unknown> = {},
  prepare?: (store: ReturnType<typeof useOobeStore>) => void
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useOobeStore()
  store.initialize({
    cookieValid: false,
    lastBrowser: null,
    llmConfigList: [],
    llmConfigured: false,
    agreementAccepted: true,
    oobeCompleted: false,
    ...init
  } as any)
  prepare?.(store)
  const wrapper = mount(component, {
    global: { plugins: [pinia, ElementPlus], stubs }
  })
  return { wrapper, store }
}

beforeEach(() => {
  vi.clearAllMocks()
  oobe.detectBrowser.mockResolvedValue(null)
  oobe.saveBrowser.mockResolvedValue(undefined)
  oobe.downloadBrowser.mockResolvedValue(null)
  oobe.startLogin.mockResolvedValue({ cookieValid: true })
  oobe.testLlmConfig.mockResolvedValue({ ok: true, message: '连接正常' })
  oobe.saveLlmConfig.mockResolvedValue({ llmConfigured: true, llmConfigList: [] })
  oobe.overwriteLlmConfig.mockResolvedValue({ llmConfigured: true, llmConfigList: [] })
  oobe.openLlmConfigWindow.mockResolvedValue({ saved: false, llmConfigList: [] })
  oobe.complete.mockResolvedValue(undefined)
  oobe.saveCompleteConfig.mockResolvedValue(undefined)
  oobe.getPreviousBossConfig.mockResolvedValue({})
  filterAuthoring.buildPrompt.mockResolvedValue({ prompt: '生成好的筛选 Prompt', warning: null })
  filterAuthoring.cancelBuildPrompt.mockResolvedValue(undefined)
  filterAuthoring.generateSearchConditions.mockResolvedValue({
    jobSourceList: [
      { type: 'expect', enabled: true },
      {
        type: 'search',
        enabled: true,
        children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
      },
      { type: 'recommend', enabled: false }
    ],
    staticCombineRecommendJobFilterConditions: [{ city: null }, { city: '杭州' }],
    combineRecommendJobFilterType: 2,
    errors: [],
    reasoning: ''
  })
  vi.stubGlobal('api', { oobe, filterAuthoring })
  vi.stubGlobal('electron', { ipcRenderer: { invoke: vi.fn().mockResolvedValue(null) } })
})

describe('OOBE 步骤埋点', () => {
  it('StepLlmIntent：选择暂不使用 / 配置大模型', async () => {
    const { wrapper } = mountStep(StepLlmIntent)
    const cards = wrapper.findAll('button.oobe-choice')
    await cards[0].trigger('click')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_llm_intent_selected',
      expect.objectContaining({ scene: 'oobe', intent: 'no' })
    )
    await cards[1].trigger('click')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_llm_intent_selected',
      expect.objectContaining({ scene: 'oobe', intent: 'yes' })
    )
  })

  it('StepBossLogin：打开登录、登录成功/失败与重新登录', async () => {
    const { wrapper, store } = mountStep(StepBossLogin)
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('打开 BOSS 直聘网站'))!
      .trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_login_launch_clicked',
      expect.objectContaining({ scene: 'oobe', relogin: false })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_login_result',
      expect.objectContaining({ scene: 'oobe', ok: true })
    )
    expect(store.state!.cookieValid).toBe(true)

    // 已登录态点击重新登录 → relogin=true；登录失败上报 ok=false
    oobe.startLogin.mockRejectedValueOnce(new Error('login timeout'))
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('重新登录'))!
      .trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_login_launch_clicked',
      expect.objectContaining({ relogin: true })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_login_result',
      expect.objectContaining({ ok: false })
    )
  })

  it('StepBrowser：下载浏览器结果、跳过与保存浏览器推进', async () => {
    const { wrapper } = mountStep(StepBrowser)
    await flushPromises()
    // 无浏览器：直接下一步 → skipped + has_browser=false
    const vm = wrapper.vm as any
    await vm.beforeNext()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_browser_step_advanced',
      expect.objectContaining({ scene: 'oobe', has_browser: false })
    )

    // 下载成功 / 取消 / 失败
    oobe.downloadBrowser.mockResolvedValueOnce({
      executablePath: 'C:/browser/chrome.exe',
      browser: 'Chrome 130.0',
      engine: 'chromium',
      compatibility: 'managed'
    })
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('直接下载'))!
      .trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith('oobe_browser_download_clicked', expect.objectContaining({ scene: 'oobe' }))
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_browser_download_result',
      expect.objectContaining({ scene: 'oobe', ok: true })
    )
    oobe.downloadBrowser.mockRejectedValueOnce(new Error('network'))
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('直接下载 Chrome'))!
      .trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_browser_download_result',
      expect.objectContaining({ ok: false })
    )

    // 已有可用浏览器：beforeNext 保存并上报 has_browser=true
    await vm.beforeNext()
    expect(oobe.saveBrowser).toHaveBeenCalled()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_browser_step_advanced',
      expect.objectContaining({ has_browser: true })
    )
  })

  it('StepLlmConfig：测试连接成功/失败与保存配置', async () => {
    const { wrapper } = mountStep(StepLlmConfig)
    const state = useOobeStore().state!
    state.llmConfig.providerCompleteApiUrl = 'https://api.deepseek.com/v1'
    state.llmConfig.model = 'deepseek-chat'
    state.llmConfig.providerApiSecret = 'test-provider-secret'

    await wrapper.find('[data-testid="oobe-llm-test"]').trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_llm_test_result',
      expect.objectContaining({ scene: 'oobe', ok: true })
    )

    oobe.testLlmConfig.mockRejectedValueOnce(new Error('unauthorized'))
    await wrapper.find('[data-testid="oobe-llm-test"]').trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_llm_test_result',
      expect.objectContaining({ ok: false })
    )

    const vm = wrapper.vm as any
    await vm.beforeNext()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_llm_config_saved',
      expect.objectContaining({ scene: 'oobe', mode: 'save' })
    )
    state.llmResetChosen = true
    await vm.beforeNext()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_llm_config_saved',
      expect.objectContaining({ mode: 'overwrite' })
    )
  })

  it('StepSearch：选择设置/跳过，以及保存成功/失败', async () => {
    const stubs = {
      JobSourceDragOrderer: { template: '<div class="job-source-stub" />' },
      StaticCombineBossRecommendFilter: { template: '<div class="static-filter-stub" />' }
    }
    const { wrapper } = mountStep(StepSearch, {}, stubs)
    await wrapper.find('[data-testid="oobe-search-setup"]').trigger('click')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_search_intent_selected',
      expect.objectContaining({ scene: 'oobe', intent: 'setup' })
    )

    // 列表视图：保存成功 → config_saved + complete
    const state = useOobeStore().state!
    state.searchView = 'form'
    const vm = wrapper.vm as any
    await expect(vm.beforeNext()).resolves.toBe(true)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_config_saved',
      expect.objectContaining({
        scene: 'oobe',
        screen_key: 'search',
        match_type: 'regex',
        llm_intent: 'unset'
      })
    )
    expect(oobe.complete).toHaveBeenCalled()

    // 保存失败 → config_save_failed(write_failed)
    oobe.saveCompleteConfig.mockRejectedValueOnce(new Error('disk full'))
    await expect(vm.beforeNext()).resolves.toBe(false)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_config_save_failed',
      expect.objectContaining({ scene: 'oobe', screen_key: 'search', error_code: 'write_failed' })
    )

    // 跳过：上报 intent=skip 并完成向导
    state.searchView = 'question'
    await wrapper.vm.$nextTick()
    await wrapper.find('[data-testid="oobe-search-skip"]').trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_search_intent_selected',
      expect.objectContaining({ intent: 'skip' })
    )
    expect(wrapper.emitted('advance')).toBeTruthy()
  })

  it('StepSearch：按筛选条件生成搜索条件成功/失败埋点', async () => {
    const stubs = {
      JobSourceDragOrderer: { template: '<div class="job-source-stub" />' },
      StaticCombineBossRecommendFilter: { template: '<div class="static-filter-stub" />' }
    }
    const { wrapper, store } = mountStep(
      StepSearch,
      { llmConfigured: true },
      stubs,
      (s) => {
        s.state!.llmIntent = 'yes'
        s.state!.searchView = 'form'
      }
    )
    await flushPromises()
    await wrapper.find('[data-testid="oobe-generate-search-conditions"]').trigger('click')
    await flushPromises()
    expect(filterAuthoring.generateSearchConditions).toHaveBeenCalled()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_search_conditions_generate_requested',
      expect.objectContaining({
        scene: 'filter-authoring',
        surface: 'oobe_search'
      })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_search_conditions_generate_finished',
      expect.objectContaining({
        scene: 'filter-authoring',
        surface: 'oobe_search',
        duration_ms: expect.any(Number),
        job_source_enabled_count: 2,
        search_keyword_count: 1,
        static_condition_count: 2,
        error_count: 0,
        has_reasoning: false
      })
    )
    expect(store.state!.jobSourceList.find((it) => it.type === 'search')?.enabled).toBe(true)
    // 生成结果不写入搜索条件历史
    expect(filterAuthoring.generateSearchConditions).toHaveBeenCalledTimes(1)

    filterAuthoring.generateSearchConditions.mockRejectedValueOnce(
      new Error('EMPTY_SEARCH_CONDITION_RESPONSE')
    )
    await wrapper.find('[data-testid="oobe-generate-search-conditions"]').trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_search_conditions_generate_failed',
      expect.objectContaining({
        scene: 'filter-authoring',
        surface: 'oobe_search',
        duration_ms: expect.any(Number),
        error_code: 'empty_response'
      })
    )
    const failedCall = vi
      .mocked(gtagRenderer)
      .mock.calls.find(([name]) => name === 'filter_search_conditions_generate_failed')
    expect(failedCall?.[1]).not.toHaveProperty('message')
  })

  it('StepReview：自动生成 Prompt 与整体保存成功/失败', async () => {
    const { wrapper, store } = mountStep(
      StepReview,
      { llmConfigured: true },
      {},
      (s) => {
        s.state!.matchType = 'ai'
        s.state!.llmIntent = 'yes'
        s.state!.llmConfigured = true
      }
    )
    await flushPromises()
    expect(filterAuthoring.buildPrompt).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'llm' })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_prompt_generated',
      expect.objectContaining({ scene: 'oobe', mode: 'llm', fallback: false, warning: false })
    )
    expect(store.state!.llmPrompt).toBe('生成好的筛选 Prompt')

    const vm = wrapper.vm as any
    await expect(vm.beforeNext()).resolves.toBe(true)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_config_saved',
      expect.objectContaining({
        scene: 'oobe',
        screen_key: 'review',
        match_type: 'ai',
        llm_intent: 'yes'
      })
    )

    oobe.saveCompleteConfig.mockRejectedValueOnce(new Error('disk full'))
    await expect(vm.beforeNext()).resolves.toBe(false)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'oobe_config_save_failed',
      expect.objectContaining({ scene: 'oobe', screen_key: 'review', error_code: 'write_failed' })
    )
  })
})
