import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessage } from 'element-plus'
import PromptAuthoringPanel from './PromptAuthoringPanel.vue'
import { FILTER_RULE_PROMPT_DRAFT_KEY } from './filter-assets'
import { gtagRenderer } from '@renderer/utils/gtag'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

const buildPrompt = vi.fn()
const generateRules = vi.fn()
const explainFilters = vi.fn()
const openWizard = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  openWizard.mockResolvedValue(null)
  buildPrompt.mockResolvedValue({ prompt: '本地生成的 Prompt', warning: null })
  generateRules.mockResolvedValue({
    fields: { expectJobNameRegExpStr: '前端', expectCityList: ['北京'] },
    errors: [],
    reasoning: '先解析城市，再生成正则。'
  })
  explainFilters.mockResolvedValue({ explanation: '当前条件总览：北京的前端岗位。' })
  vi.stubGlobal('api', {
    filterAuthoring: {
      buildPrompt,
      generateRules,
      explainFilters,
      openWizard
    },
    getDaemonEndpoint: vi.fn().mockResolvedValue(null)
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke: vi.fn().mockResolvedValue(undefined) } })
})

function mountPanel(form: Record<string, any>) {
  return mount(PromptAuthoringPanel, {
    props: { form },
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: { template: '<div><slot /></div>' },
        // 生成内容列用了作用域插槽；stub 里给一个空 row，避免测试环境没有行数据
        ElTableColumn: { template: '<div><slot :row="{}" /></div>' },
        ElDialog: {
          props: ['modelValue'],
          template:
            '<div v-if="modelValue" class="dialog-stub"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
}

describe('PromptAuthoringPanel', () => {
  it('从当前正则生成草稿，确认后才回填', async () => {
    const form: Record<string, any> = { jobFilterLlmPrompt: '旧 Prompt' }
    const wrapper = mountPanel(form)
    const button = wrapper
      .findAll('button')
      .find((it) => it.text().includes('从当前字符串/正则匹配规则生成 Prompt'))!
    await button.trigger('click')
    await flushPromises()
    expect(buildPrompt).toHaveBeenCalledWith(expect.objectContaining({ form, mode: 'local' }))
    expect(form.jobFilterLlmPrompt).toBe('旧 Prompt')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_generate_finished',
      expect.objectContaining({
        scene: 'filter-authoring',
        source: 'form',
        mode: 'local',
        warning: false
      })
    )

    const apply = wrapper.findAll('button').find((it) => it.text() === '应用到 Prompt')!
    await apply.trigger('click')
    await flushPromises()
    expect(form.jobFilterLlmPrompt).toBe('本地生成的 Prompt')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_preview_applied',
      expect.objectContaining({ scene: 'filter-authoring', source: 'form' })
    )
  })

  it('不再提供生成方式选择；AI 润色在预览弹窗里，润色的是当前草稿', async () => {
    buildPrompt
      .mockResolvedValueOnce({ prompt: '本地生成的 Prompt', warning: null })
      .mockResolvedValueOnce({ prompt: '润色后的 Prompt', warning: null })
    const form: Record<string, any> = {}
    const wrapper = mountPanel(form)
    expect(wrapper.text()).not.toContain('生成方式')
    expect(wrapper.text()).not.toContain('LLM 润色')

    await wrapper
      .findAll('button')
      .find((it) => it.text().includes('从当前字符串/正则匹配规则生成 Prompt'))!
      .trigger('click')
    await flushPromises()
    const textarea = wrapper.find('textarea')
    await textarea.setValue('用户改过的草稿')

    const polish = wrapper.findAll('button').find((it) => it.text() === 'AI 润色')!
    expect(polish.attributes('disabled')).toBeUndefined()
    await polish.trigger('click')
    await flushPromises()

    expect(buildPrompt).toHaveBeenLastCalledWith(
      expect.objectContaining({ form, draft: '用户改过的草稿', mode: 'llm' })
    )
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('润色后的 Prompt')
    expect(form.jobFilterLlmPrompt).toBeUndefined()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_polish_finished',
      expect.objectContaining({ scene: 'filter-authoring', ok: true })
    )
  })

  it('使用大模型生成筛选条件：对话框输入后先预览，应用后只写生成字段', async () => {
    const form: Record<string, any> = {
      jobFilterLlmPrompt: '北京前端',
      expectJobNameRegExpStr: '旧值',
      expectJobDescRegExpStr: '旧描述'
    }
    const wrapper = mountPanel(form)
    const open = wrapper.findAll('button').find((it) => it.text() === '使用大模型生成筛选条件')!
    await open.trigger('click')
    await flushPromises()
    const textarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    await textarea.setValue('北京前端')
    const generate = wrapper.findAll('button').find((it) => it.text() === '生成规则')!
    await generate.trigger('click')
    await flushPromises()
    expect(generateRules).toHaveBeenCalledWith({ prompt: '北京前端' })
    expect(wrapper.text()).toContain('查看深度思考')
    expect((wrapper.vm as any).ruleReasoning).toBe('先解析城市，再生成正则。')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_rules_generate_finished',
      expect.objectContaining({
        scene: 'filter-authoring',
        field_count: 2,
        error_count: 0,
        has_reasoning: true
      })
    )
    const apply = wrapper.findAll('button').find((it) => it.text() === '应用到表单')!
    await apply.trigger('click')
    await flushPromises()
    expect(form.expectJobNameRegExpStr).toBe('前端')
    expect(form.expectCityList).toEqual(['北京'])
    expect(form.expectJobDescRegExpStr).toBe('旧描述')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_rules_applied',
      expect.objectContaining({ scene: 'filter-authoring', field_count: expect.any(Number) })
    )
    // 应用后输入框一起关闭
    expect((wrapper.vm as any).manualRuleVisible).toBe(false)
  })

  it('生成规则后保留输入框：取消预览可直接改 Prompt 再生成', async () => {
    const wrapper = mountPanel({})
    const open = wrapper.findAll('button').find((it) => it.text() === '使用大模型生成筛选条件')!
    await open.trigger('click')
    await flushPromises()
    const textarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    await textarea.setValue('北京前端')
    const generate = wrapper.findAll('button').find((it) => it.text() === '生成规则')!
    await generate.trigger('click')
    await flushPromises()

    // 预览打开时输入框仍然存在
    expect((wrapper.vm as any).manualRuleVisible).toBe(true)
    expect(wrapper.text()).toContain('应用到表单')

    // 取消预览：回到输入框，Prompt 原样保留
    const cancel = wrapper
      .findAll('button')
      .filter((it) => it.text() === '取消')
      .at(-1)!
    await cancel.trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('应用到表单')
    expect((wrapper.vm as any).manualRuleVisible).toBe(true)
    expect((textarea.element as HTMLTextAreaElement).value).toBe('北京前端')

    // 调整后可以再次生成
    await textarea.setValue('上海后端')
    await generate.trigger('click')
    await flushPromises()
    expect(generateRules).toHaveBeenLastCalledWith({ prompt: '上海后端' })
    expect(wrapper.text()).toContain('应用到表单')
  })

  it('使用大模型生成筛选条件：回显草稿且不覆盖表单 Prompt', async () => {
    localStorage.setItem(FILTER_RULE_PROMPT_DRAFT_KEY, '上次的草稿')
    const form: Record<string, any> = { jobFilterLlmPrompt: '表单 Prompt' }
    const wrapper = mountPanel(form)
    const open = wrapper.findAll('button').find((it) => it.text() === '使用大模型生成筛选条件')!
    await open.trigger('click')
    await flushPromises()
    const textarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    expect((textarea.element as HTMLTextAreaElement).value).toBe('上次的草稿')

    await textarea.setValue('这次输入的 Prompt')
    const generate = wrapper.findAll('button').find((it) => it.text() === '生成规则')!
    await generate.trigger('click')
    await flushPromises()
    expect(generateRules).toHaveBeenCalledWith({ prompt: '这次输入的 Prompt' })
    expect(form.jobFilterLlmPrompt).toBe('表单 Prompt')

    const openAgain = wrapper
      .findAll('button')
      .find((it) => it.text() === '使用大模型生成筛选条件')!
    await openAgain.trigger('click')
    await flushPromises()
    const textareaAgain = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    expect((textareaAgain.element as HTMLTextAreaElement).value).toBe('这次输入的 Prompt')
  })

  it('没有深度思考内容时不显示「查看深度思考」', async () => {
    generateRules.mockResolvedValueOnce({
      fields: { expectJobNameRegExpStr: '前端' },
      errors: [],
      reasoning: ''
    })
    const wrapper = mountPanel({})
    const open = wrapper.findAll('button').find((it) => it.text() === '使用大模型生成筛选条件')!
    await open.trigger('click')
    await flushPromises()
    const textarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    await textarea.setValue('北京前端')
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '生成规则')!
      .trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('查看深度思考')
    expect((wrapper.vm as any).ruleReasoning).toBe('')
  })

  it('对话框没有输入时不请求生成规则', async () => {
    localStorage.removeItem(FILTER_RULE_PROMPT_DRAFT_KEY)
    const wrapper = mountPanel({})
    const open = wrapper.findAll('button').find((it) => it.text() === '使用大模型生成筛选条件')!
    await open.trigger('click')
    await flushPromises()
    const generate = wrapper.findAll('button').find((it) => it.text() === '生成规则')!
    await generate.trigger('click')
    await flushPromises()
    expect(generateRules).not.toHaveBeenCalled()
  })

  it('section=prompt 只显示生成 Prompt 工具；section=rule 只显示大模型生成筛选条件', async () => {
    const promptWrapper = mount(PromptAuthoringPanel, {
      props: { form: {}, section: 'prompt' },
      global: { plugins: [ElementPlus] }
    })
    await flushPromises()
    expect(promptWrapper.text()).toContain('从当前字符串/正则匹配规则生成 Prompt')
    expect(promptWrapper.text()).not.toContain('使用大模型生成筛选条件')
    expect(promptWrapper.text()).not.toContain('使用大模型解读筛选条件')

    const ruleWrapper = mount(PromptAuthoringPanel, {
      props: { form: {}, section: 'rule' },
      global: { plugins: [ElementPlus] }
    })
    await flushPromises()
    expect(ruleWrapper.text()).toContain('使用大模型生成筛选条件')
    expect(ruleWrapper.text()).toContain('使用大模型解读筛选条件')
    // 直接基于表单 Prompt 生成的入口已删除，只剩对话框入口
    expect(ruleWrapper.text()).not.toContain('从 Prompt 生成正则')
    expect(ruleWrapper.text()).not.toContain('手动输入 Prompt')
    expect(ruleWrapper.text()).not.toContain('从当前字符串/正则匹配规则生成 Prompt')
  })

  it('使用大模型解读筛选条件：点击入口后发送当前筛选字段并展示解读', async () => {
    const wrapper = mountPanel({ expectCityList: ['北京'], expectSalaryLow: 20 })
    const button = wrapper.findAll('button').find((it) => it.text() === '使用大模型解读筛选条件')!
    await button.trigger('click')
    await flushPromises()

    expect(explainFilters).toHaveBeenCalledWith({
      config: expect.objectContaining({
        expectCityList: ['北京'],
        expectSalaryLow: 20
      }),
      requestId: expect.any(String)
    })
    expect(wrapper.text()).toContain('当前条件总览')
  })

  it('输入对话框为空时提示向导入口，且可用同一向导生成草稿', async () => {
    localStorage.removeItem(FILTER_RULE_PROMPT_DRAFT_KEY)
    openWizard.mockResolvedValue({ keywords: ['前端'], companyDescription: '', notSuit: {} })
    const form: Record<string, any> = { jobFilterLlmPrompt: '表单 Prompt' }
    const wrapper = mountPanel(form)
    const open = wrapper.findAll('button').find((it) => it.text() === '使用大模型生成筛选条件')!
    await open.trigger('click')
    await flushPromises()

    const manualTextarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    expect(manualTextarea.attributes('placeholder')).toBe(
      '这里不知道怎么填？试试下方 用向导生成Prompt 按钮'
    )

    const wizardButton = wrapper.findAll('button').find((it) => it.text() === '用向导生成Prompt')!
    expect(wizardButton).toBeTruthy()
    await wizardButton.trigger('click')
    await flushPromises()

    // 字符串/正则场景不收集公司描述
    expect(openWizard).toHaveBeenCalledWith(
      expect.objectContaining({ showCompanyDescription: false })
    )
    expect(buildPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        wizard: expect.objectContaining({ keywords: ['前端'], companyDescription: '' }),
        mode: 'local'
      })
    )
    expect((manualTextarea.element as HTMLTextAreaElement).value).toBe('本地生成的 Prompt')
    expect(localStorage.getItem(FILTER_RULE_PROMPT_DRAFT_KEY)).toBe('本地生成的 Prompt')
    // 只填对话框草稿，不碰表单里的 Prompt
    expect(form.jobFilterLlmPrompt).toBe('表单 Prompt')
  })

  it('应用生成的规则时一并回填不合适处理', async () => {
    const form: Record<string, any> = {
      expectCityNotMatchStrategy: 1,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1,
      expectSalaryNotMatchStrategy: 3,
      jobNotMatchStrategy: 2,
      jobNotActiveStrategy: 1
    }
    const wrapper = mountPanel(form)
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '使用大模型生成筛选条件')!
      .trigger('click')
    await flushPromises()
    const textarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    await textarea.setValue('北京前端')
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '生成规则')!
      .trigger('click')
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '应用到表单')!
      .trigger('click')
    await flushPromises()

    expect(form.expectJobNameRegExpStr).toBe('前端')
    expect(form.expectCityNotMatchStrategy).toBe(1)
    expect(form.strategyScopeOptionWhenMarkJobCityNotMatch).toBe(1)
    expect(form.expectSalaryNotMatchStrategy).toBe(3)
    expect(form.jobNotMatchStrategy).toBe(2)
    expect(form.jobNotActiveStrategy).toBe(1)
  })

  it('向导完成后应用 Prompt 时一并回填不合适处理', async () => {
    openWizard.mockResolvedValue({
      cities: ['北京'],
      keywords: [],
      companyDescription: '',
      activeRange: 0,
      notSuit: {
        expectCityNotMatchStrategy: 1,
        strategyScopeOptionWhenMarkJobCityNotMatch: 1
      }
    })
    const form: Record<string, any> = { jobFilterLlmPrompt: '旧 Prompt' }
    const wrapper = mountPanel(form)
    await wrapper
      .findAll('button')
      .find((it) => it.text().includes('用向导生成 Prompt'))!
      .trigger('click')
    await flushPromises()

    await wrapper
      .findAll('button')
      .find((it) => it.text() === '应用到 Prompt')!
      .trigger('click')
    await flushPromises()
    expect(form.jobFilterLlmPrompt).toBe('本地生成的 Prompt')
    expect(form.expectCityNotMatchStrategy).toBe(1)
    expect(form.strategyScopeOptionWhenMarkJobCityNotMatch).toBe(1)
  })

  it('打开向导：以独立窗口打开，并带上公司描述开关与不合适处理初值', async () => {
    const form: Record<string, any> = { jobNotMatchStrategy: 2 }
    const wrapper = mountPanel(form)
    const button = wrapper.findAll('button').find((it) => it.text().includes('用向导生成 Prompt'))!
    await button.trigger('click')
    await flushPromises()
    expect(openWizard).toHaveBeenCalledWith({
      showCompanyDescription: true,
      initialNotSuitConfig: expect.objectContaining({ jobNotMatchStrategy: 2 }),
      initialActiveRange: 0
    })
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_wizard_opened',
      expect.objectContaining({ scene: 'filter-authoring', purpose: 'prompt' })
    )
  })

  it('取消向导（窗口返回 null）不生成任何草稿', async () => {
    const form: Record<string, any> = { jobFilterLlmPrompt: '旧 Prompt' }
    const wrapper = mountPanel(form)
    const open = wrapper.findAll('button').find((it) => it.text().includes('用向导生成 Prompt'))!
    await open.trigger('click')
    await flushPromises()
    expect(openWizard).toHaveBeenCalled()
    expect(buildPrompt).not.toHaveBeenCalled()
    expect(form.jobFilterLlmPrompt).toBe('旧 Prompt')
  })

  it('向导完成后用结构化条件生成本地草稿（只在确认前不写表单）', async () => {
    openWizard.mockResolvedValue({
      cities: ['北京'],
      keywords: ['前端'],
      workExpKinds: ['custom'],
      workExpYears: { min: 3, max: 5 },
      companyDescription: '世界500强',
      activeRange: 5,
      notSuit: {}
    })
    const form: Record<string, any> = { jobFilterLlmPrompt: '旧 Prompt' }
    const wrapper = mountPanel(form)
    const open = wrapper.findAll('button').find((it) => it.text().includes('用向导生成 Prompt'))!
    await open.trigger('click')
    await flushPromises()

    expect(buildPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        wizard: expect.objectContaining({
          cities: ['北京'],
          keywords: ['前端'],
          workExpKinds: ['custom'],
          workExpYears: { min: 3, max: 5 },
          companyDescription: '世界500强',
          activeRange: 5
        }),
        mode: 'local'
      })
    )
    // 草稿只进预览，不直接覆盖表单
    expect(form.jobFilterLlmPrompt).toBe('旧 Prompt')
  })

  it('本地生成 Prompt 失败上报 promptGenerateFailed', async () => {
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    buildPrompt.mockRejectedValueOnce(new Error('BOOM'))
    const wrapper = mountPanel({})
    await wrapper
      .findAll('button')
      .find((it) => it.text().includes('从当前字符串/正则匹配规则生成 Prompt'))!
      .trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_generate_failed',
      expect.objectContaining({ scene: 'filter-authoring', source: 'form', mode: 'local', error_code: 'unknown' })
    )
    expect(error).toHaveBeenCalled()
  })

  it('AI 润色失败上报 polishFinished ok=false', async () => {
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    buildPrompt
      .mockResolvedValueOnce({ prompt: '本地生成的 Prompt', warning: null })
      .mockRejectedValueOnce(new Error('FILTER_PROMPT_BUILD_FAILED'))
    const wrapper = mountPanel({})
    await wrapper
      .findAll('button')
      .find((it) => it.text().includes('从当前字符串/正则匹配规则生成 Prompt'))!
      .trigger('click')
    await flushPromises()
    await wrapper.findAll('button').find((it) => it.text() === 'AI 润色')!.trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_prompt_polish_finished',
      expect.objectContaining({ scene: 'filter-authoring', ok: false })
    )
    expect(error).toHaveBeenCalled()
  })

  it('生成筛选条件失败时上报归类错误码', async () => {
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(() => undefined as never)
    generateRules.mockRejectedValueOnce(new Error('REQUEST_FAILED'))
    const wrapper = mountPanel({})
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '使用大模型生成筛选条件')!
      .trigger('click')
    await flushPromises()
    const textarea = wrapper
      .findAll('textarea')
      .find((it) => it.attributes('placeholder')?.includes('这里不知道怎么填'))!
    await textarea.setValue('北京前端')
    await wrapper.findAll('button').find((it) => it.text() === '生成规则')!.trigger('click')
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_rules_generate_failed',
      expect.objectContaining({ scene: 'filter-authoring', error_code: 'llm_error' })
    )
    expect(error).toHaveBeenCalled()
  })
})
