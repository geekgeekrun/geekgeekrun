import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import ElementPlus from 'element-plus'

// —— vue-router：组件只用 router.replace，用轻量 mock ——
const routerReplace = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: routerReplace })
}))

// —— element-plus：保留真实组件（表单/复选/单选/输入等），仅覆盖命令式 API ——
// vi.mock 工厂会被提升到文件顶部，共享 spy 必须用 vi.hoisted 声明
const { messageBoxConfirm, messageError, messageSuccess, messageFn } = vi.hoisted(() => ({
  messageBoxConfirm: vi.fn(),
  messageError: vi.fn(),
  messageSuccess: vi.fn(),
  messageFn: vi.fn()
}))
vi.mock('element-plus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('element-plus')>()
  const ElMessage = Object.assign(messageFn, { error: messageError, success: messageSuccess })
  return {
    ...actual,
    ElMessage,
    ElMessageBox: { confirm: messageBoxConfirm }
  }
})

import ReadNoReplyReminder from './ReadNoReplyReminder.vue'

// —— RunningOverlay 替身：暴露 show/hide 间谍，渲染 op-buttons 插槽 ——
const showSpy = vi.fn()
const hideSpy = vi.fn()
let overlayStatus = 0 // 0 = RUNNING（见 RUNNING_STATUS_ENUM）
const RunningOverlayStub = defineComponent({
  name: 'RunningOverlay',
  props: ['workerId', 'runRecordId'],
  setup(_, { slots, expose }) {
    expose({ show: showSpy, hide: hideSpy })
    return () =>
      h(
        'div',
        { class: 'running-overlay-stub' },
        slots['op-buttons']?.({ currentRunningStatus: overlayStatus })
      )
  }
})

// el-tooltip 依赖 popper/teleport，测试中用透传替身仅渲染触发内容（默认插槽）
const passthrough = (name: string) => ({ name, template: '<div><slot /></div>' })

// —— electron IPC ——
const invoke = vi.fn()
const send = vi.fn()
const removeListener = vi.fn()
let ipcHandlers: Record<string, (...args: unknown[]) => void> = {}
const on = vi.fn((channel: string, handler: (...args: unknown[]) => void) => {
  ipcHandlers[channel] = handler
  return () => {
    delete ipcHandlers[channel]
  }
})

// 可被单个用例覆写的 IPC 响应
let configFileContent: unknown
let resumeContent: unknown
let workers: unknown[]

function defaultInvoke(channel: string): Promise<unknown> {
  switch (channel) {
    case 'fetch-config-file-content':
      return Promise.resolve(configFileContent)
    case 'fetch-resume-content':
      return Promise.resolve(resumeContent)
    case 'get-task-manager-list':
      return Promise.resolve({ workers })
    case 'check-is-resume-content-valid':
      return Promise.resolve(true)
    case 'check-if-llm-config-list-valid':
      return Promise.resolve(true)
    case 'check-if-auto-remind-prompt-valid':
      return Promise.resolve(true)
    case 'resume-content-enough-detect':
      return Promise.resolve(true)
    case 'run-read-no-reply-auto-reminder':
      return Promise.resolve({ runRecordId: 'rr-1' })
    default:
      return Promise.resolve(undefined)
  }
}

function makeConfig(over: {
  autoReminder?: Record<string, unknown>
  expectJobTypeRegExpStr?: string
  blockCompanyNameRegExpStr?: string
  fieldsForUseCommonConfig?: Record<string, unknown>
  commonJobConditionConfig?: Record<string, unknown>
} = {}) {
  return {
    config: {
      'boss.json': {
        autoReminder: over.autoReminder ?? {},
        expectJobTypeRegExpStr: over.expectJobTypeRegExpStr ?? '',
        blockCompanyNameRegExpStr: over.blockCompanyNameRegExpStr ?? '',
        fieldsForUseCommonConfig: over.fieldsForUseCommonConfig ?? {}
      },
      'common-job-condition-config.json': over.commonJobConditionConfig ?? {}
    }
  }
}

let wrapper: ReturnType<typeof mount> | null = null

async function mountPage() {
  const { createPinia, setActivePinia } = await import('pinia')
  setActivePinia(createPinia())
  wrapper = mount(ReadNoReplyReminder, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        RunningOverlay: RunningOverlayStub,
        ElTooltip: passthrough('ElTooltip'),
        'el-tooltip': passthrough('ElTooltip'),
        ElSelect: passthrough('ElSelect'),
        'el-select': passthrough('ElSelect'),
        ElOption: passthrough('ElOption'),
        'el-option': passthrough('ElOption')
      }
    }
  })
  await flushPromises()
  return wrapper
}

const findBtn = (text: string) =>
  wrapper!.findAll('button').find((b) => b.text().includes(text))

const findByText = (selector: string, text: string) =>
  wrapper!.findAll(selector).find((el) => el.text().includes(text))

beforeEach(() => {
  configFileContent = makeConfig()
  resumeContent = { expectJob: '前端工程师' }
  workers = []
  overlayStatus = 0
  ipcHandlers = {}
  invoke.mockReset()
  invoke.mockImplementation(defaultInvoke)
  send.mockReset()
  removeListener.mockReset()
  on.mockClear()
  showSpy.mockReset()
  hideSpy.mockReset()
  routerReplace.mockReset()
  messageBoxConfirm.mockReset()
  messageBoxConfirm.mockRejectedValue(new Error('cancel'))
  messageError.mockReset()
  messageSuccess.mockReset()
  messageFn.mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send, on, removeListener } })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

afterEach(() => {
  if (wrapper) {
    wrapper.unmount()
    wrapper = null
  }
  vi.unstubAllGlobals()
})

describe('ReadNoReplyReminder', () => {
  it('挂载后渲染主表单结构与关键区块', async () => {
    await mountPage()
    const text = wrapper!.text()
    expect(text).toContain('开场白话术')
    expect(text).toContain('跟进话术')
    expect(text).toContain('跟进间隔（分钟）')
    expect(text).toContain('跟进时限（天）')
    expect(findBtn('开始提醒')).toBeTruthy()
  })

  it('挂载时按渠道拉取配置/简历/任务列表', async () => {
    await mountPage()
    const channels = invoke.mock.calls.map((c) => c[0])
    expect(channels).toContain('fetch-config-file-content')
    expect(channels).toContain('fetch-resume-content')
    expect(channels).toContain('get-task-manager-list')
  })

  it('注册 common-job-condition-config-updated 与 need-to-check-runtime-dependencies 监听', async () => {
    await mountPage()
    expect(Object.keys(ipcHandlers)).toEqual(
      expect.arrayContaining([
        'common-job-condition-config-updated',
        'need-to-check-runtime-dependencies'
      ])
    )
  })

  it('职位类型正则为空时展示禁用复选框（提示需先配置正则）', async () => {
    configFileContent = makeConfig({ expectJobTypeRegExpStr: '' })
    await mountPage()
    // 禁用分支：不出现“当前职位类型正则：”
    expect(wrapper!.text()).not.toContain('当前职位类型正则：')
  })

  it('职位类型正则非空时展示当前正则文案', async () => {
    configFileContent = makeConfig({ expectJobTypeRegExpStr: '前端|web' })
    await mountPage()
    expect(wrapper!.text()).toContain('当前职位类型正则：前端|web')
  })

  it('不期望投递公司正则非空时展示当前正则文案', async () => {
    configFileContent = makeConfig({ blockCompanyNameRegExpStr: '外包公司' })
    await mountPage()
    expect(wrapper!.text()).toContain('当前不期望投递公司正则：外包公司')
  })

  it('rechatContentSource=GEMINI 时展示简历期望职位与 LLM 公共设置区', async () => {
    configFileContent = makeConfig({
      expectJobTypeRegExpStr: '前端',
      autoReminder: { rechatContentSource: 2 }
    })
    resumeContent = { expectJob: '高级前端' }
    await mountPage()
    const text = wrapper!.text()
    expect(text).toContain('当前简历中填写的期望职位：高级前端')
    // LLM 公共设置区（编辑简历按钮）
    expect(findBtn('编辑简历')).toBeTruthy()
  })

  it('openContentSource=CONSTANT 时渲染固定文案输入框', async () => {
    configFileContent = makeConfig({ autoReminder: { openContentSource: 1 } })
    await mountPage()
    expect(wrapper!.find('textarea').exists()).toBe(true)
  })

  it('openContentSource=GEMINI 时展示“开场白话术”提示词编辑按钮', async () => {
    configFileContent = makeConfig({ autoReminder: { openContentSource: 2 } })
    await mountPage()
    expect(findBtn('使用外部编辑器编辑“开场白话术”提示词模板')).toBeTruthy()
  })

  it('点击开场白 GEMINI 单选后切换出提示词编辑按钮（交互式）', async () => {
    await mountPage()
    // 初始固定文案模式，无 GEMINI 提示词按钮
    expect(findBtn('使用外部编辑器编辑“开场白话术”提示词模板')).toBeFalsy()
    const radio = findByText('.el-radio', '由大语言模型生成的内容')
    expect(radio).toBeTruthy()
    await radio!.find('input').setValue()
    await flushPromises()
    expect(findBtn('使用外部编辑器编辑“开场白话术”提示词模板')).toBeTruthy()
  })

  it('点击“编辑提示词”按钮通过 IPC send 打开外部编辑器', async () => {
    configFileContent = makeConfig({ autoReminder: { openContentSource: 2 } })
    await mountPage()
    const btn = findBtn('使用外部编辑器编辑“开场白话术”提示词模板')
    await btn!.trigger('click')
    await flushPromises()
    expect(send).toHaveBeenCalledWith('no-reply-reminder-prompt-edit', { type: 'open' })
  })

  it('点击“还原默认模板”走 IPC invoke 并弹出成功提示', async () => {
    configFileContent = makeConfig({ autoReminder: { openContentSource: 2 } })
    await mountPage()
    const btn = findBtn('还原默认“开场白话术”提示词模板')
    await btn!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('overwrite-auto-remind-prompt-with-default', {
      type: 'open'
    })
    // restoreDefaultTemplate 以函数形式调用 ElMessage({ type: 'success', ... })
    expect(messageFn).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }))
  })

  it('点击“编辑简历”走 IPC invoke 并刷新简历内容', async () => {
    configFileContent = makeConfig({
      expectJobTypeRegExpStr: '前端',
      autoReminder: { rechatContentSource: 2 }
    })
    await mountPage()
    invoke.mockClear()
    const btn = findBtn('编辑简历')
    await btn!.trigger('click')
    await flushPromises()
    const channels = invoke.mock.calls.map((c) => c[0])
    expect(channels).toContain('resume-edit')
    expect(channels).toContain('fetch-resume-content')
  })

  it('mitt 事件 config-saved 触发配置重新拉取', async () => {
    const mittBus = (await import('@renderer/utils/mitt')).default
    await mountPage()
    invoke.mockClear()
    mittBus.emit('auto-start-chat-with-boss-config-saved')
    await flushPromises()
    expect(invoke.mock.calls.map((c) => c[0])).toContain('fetch-config-file-content')
  })

  it('common-job-condition-config-updated 事件在使用公共配置时更新展示的正则', async () => {
    configFileContent = makeConfig({
      fieldsForUseCommonConfig: { jobDetail: true },
      commonJobConditionConfig: { expectJobTypeRegExpStr: '旧正则' }
    })
    await mountPage()
    expect(wrapper!.text()).toContain('当前职位类型正则：旧正则')
    ipcHandlers['common-job-condition-config-updated'](
      {},
      { config: { expectJobTypeRegExpStr: '新正则', expectCompanies: [' A ', 'B'] } }
    )
    await flushPromises()
    expect(wrapper!.text()).toContain('当前职位类型正则：新正则')
  })

  it('need-to-check-runtime-dependencies 事件触发路由跳回首页', async () => {
    await mountPage()
    ipcHandlers['need-to-check-runtime-dependencies']()
    await flushPromises()
    expect(routerReplace).toHaveBeenCalledWith('/')
  })

  it('取消勾选“跟进时限”后展示“将会跟进所有聊天”提示', async () => {
    await mountPage()
    // 默认 rechatLimitDay=21，启用中，展示日期
    expect(wrapper!.text()).toContain('之前列表中没有进展的聊天')
    // “启用”复选框是页面中最后一个 checkbox（前两个为职位/公司正则占位），取消勾选
    const checkboxes = wrapper!.findAll('input[type=checkbox]')
    await checkboxes[checkboxes.length - 1].setValue(false)
    await flushPromises()
    expect(wrapper!.text()).toContain('这将会跟进列表中所有聊天')
  })

  it('非 LLM 模式点击“开始提醒”：保存配置并启动复聊、显示运行浮层', async () => {
    // 默认 openContentSource=1, rechatContentSource=1（非 LLM）
    await mountPage()
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    const channels = invoke.mock.calls.map((c) => c[0])
    expect(channels).toContain('save-config-file-from-ui')
    expect(channels).toContain('run-read-no-reply-auto-reminder')
    expect(showSpy).toHaveBeenCalled()
  })

  it('LLM 模式点击“开始提醒”：简历无效则弹窗且不启动复聊', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    invoke.mockImplementation((channel: string) => {
      if (channel === 'check-is-resume-content-valid') return Promise.resolve(false)
      return defaultInvoke(channel)
    })
    messageBoxConfirm.mockRejectedValue(new Error('cancel')) // 用户取消编辑简历
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    expect(messageBoxConfirm).toHaveBeenCalled()
    expect(invoke.mock.calls.map((c) => c[0])).not.toContain('run-read-no-reply-auto-reminder')
  })

  it('LLM 模式点击“开始提醒”：全部校验通过且简历充足则启动复聊', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    const channels = invoke.mock.calls.map((c) => c[0])
    expect(channels).toContain('check-is-resume-content-valid')
    expect(channels).toContain('check-if-llm-config-list-valid')
    expect(channels).toContain('check-if-auto-remind-prompt-valid')
    expect(channels).toContain('run-read-no-reply-auto-reminder')
  })

  it('启动复聊抛核心组件损坏错误时提示并跳回首页', async () => {
    await mountPage()
    invoke.mockImplementation((channel: string) => {
      if (channel === 'run-read-no-reply-auto-reminder') {
        return Promise.reject(new Error('NEED_TO_CHECK_RUNTIME_DEPENDENCIES'))
      }
      return defaultInvoke(channel)
    })
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    expect(messageError).toHaveBeenCalled()
    expect(routerReplace).toHaveBeenCalledWith('/')
  })

  it('点击“模拟已读不回复聊过程”按钮：校验通过后 send 试跑消息', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    const btn = findBtn('使用当前配置模拟已读不回自动复聊过程')
    expect(btn).toBeTruthy()
    await btn!.trigger('click')
    await flushPromises()
    expect(send).toHaveBeenCalledWith(
      'test-llm-config-effect',
      expect.objectContaining({ autoReminderConfig: expect.any(Object) })
    )
  })

  it('运行浮层“结束任务”按钮：调用停止 IPC 并隐藏浮层', async () => {
    overlayStatus = 0 // RUNNING
    await mountPage()
    const stopBtn = findBtn('结束任务')
    expect(stopBtn).toBeTruthy()
    await stopBtn!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('stop-read-no-reply-auto-reminder')
    expect(hideSpy).toHaveBeenCalled()
  })

  it('运行浮层非运行态展示“关闭”按钮，点击隐藏浮层', async () => {
    overlayStatus = 1 // NORMAL_EXITED
    await mountPage()
    const closeBtn = findBtn('关闭')
    expect(closeBtn).toBeTruthy()
    await closeBtn!.trigger('click')
    await flushPromises()
    expect(hideSpy).toHaveBeenCalled()
  })

  it('挂载时发现已在运行的同名 worker，则显示运行浮层', async () => {
    workers = [
      {
        workerId: 'readNoReplyAutoReminderMain',
        runtimeStorage: {
          stepStatusMapByStepId: { s1: { runRecordId: 'existing-rr' } }
        }
      }
    ]
    await mountPage()
    expect(showSpy).toHaveBeenCalled()
  })

  it('handleSubmit 会发送埋点事件（gtag）', async () => {
    await mountPage()
    send.mockClear()
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    const gtagNames = send.mock.calls
      .filter((c) => c[0] === 'gtag')
      .map((c) => (c[1] as { name: string }).name)
    expect(gtagNames).toContain('run_read_no_reply_reminder_clicked')
  })

  it('跟进间隔输入框失焦触发规整逻辑（handleThrottleIntervalMinutesBlur）', async () => {
    await mountPage()
    // 跟进间隔是页面第一个 el-input-number
    const firstNumberInput = wrapper!.find('.el-input-number input')
    expect(firstNumberInput.exists()).toBe(true)
    await firstNumberInput.trigger('blur')
    await flushPromises()
    // 失焦后间隔仍不小于最小值 3
    expect(wrapper!.text()).toContain('分钟内不多次跟进同一BOSS')
  })

  it('启用“跟进时限”后展示截止日期提示', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatLimitDay: 0 } })
    await mountPage()
    expect(wrapper!.text()).toContain('这将会跟进列表中所有聊天')
    const checkboxes = wrapper!.findAll('input[type=checkbox]')
    await checkboxes[checkboxes.length - 1].setValue(true)
    await flushPromises()
    expect(wrapper!.text()).toContain('之前列表中没有进展的聊天')
  })

  it('“跟进话术”提示词的编辑/还原按钮走对应 IPC（type=rechat）', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    await findBtn('使用外部编辑器编辑“跟进话术”提示词模板')!.trigger('click')
    await flushPromises()
    expect(send).toHaveBeenCalledWith('no-reply-reminder-prompt-edit', { type: 'rechat' })

    await findBtn('还原默认“跟进话术”提示词模板')!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('overwrite-auto-remind-prompt-with-default', {
      type: 'rechat'
    })
  })

  it('LLM 模式：大模型配置无效时弹出修正确认框且不启动复聊', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    invoke.mockImplementation((channel: string) => {
      if (channel === 'check-if-llm-config-list-valid') {
        return Promise.reject(new Error('CANNOT_FIND_VALID_CONFIG'))
      }
      return defaultInvoke(channel)
    })
    messageBoxConfirm.mockRejectedValue(new Error('cancel'))
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    expect(messageBoxConfirm).toHaveBeenCalled()
    expect(invoke.mock.calls.map((c) => c[0])).not.toContain('run-read-no-reply-auto-reminder')
  })

  it('LLM 模式：提示词缺少简历占位符时弹出还原确认框且不启动复聊', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    invoke.mockImplementation((channel: string) => {
      if (channel === 'check-if-auto-remind-prompt-valid') {
        return Promise.reject(new Error('RESUME_PLACEHOLDER_NOT_EXIST'))
      }
      return defaultInvoke(channel)
    })
    messageBoxConfirm.mockRejectedValue(new Error('cancel'))
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    expect(messageBoxConfirm).toHaveBeenCalled()
    expect(invoke.mock.calls.map((c) => c[0])).not.toContain('run-read-no-reply-auto-reminder')
  })

  it('LLM 模式：简历内容不够充足时用户取消则不启动复聊', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    invoke.mockImplementation((channel: string) => {
      if (channel === 'resume-content-enough-detect') return Promise.resolve(false)
      return defaultInvoke(channel)
    })
    messageBoxConfirm.mockRejectedValue(new Error('cancel'))
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    expect(messageBoxConfirm).toHaveBeenCalled()
    expect(invoke.mock.calls.map((c) => c[0])).not.toContain('run-read-no-reply-auto-reminder')
  })

  it('LLM 模式：简历不够充足但用户确认继续则启动复聊', async () => {
    configFileContent = makeConfig({ autoReminder: { rechatContentSource: 2 } })
    await mountPage()
    invoke.mockImplementation((channel: string) => {
      if (channel === 'resume-content-enough-detect') return Promise.resolve(false)
      return defaultInvoke(channel)
    })
    messageBoxConfirm.mockResolvedValue('confirm')
    await findBtn('开始提醒')!.trigger('click')
    await flushPromises()
    expect(invoke.mock.calls.map((c) => c[0])).toContain('run-read-no-reply-auto-reminder')
  })

  it('卸载时移除运行时依赖监听并注销公共配置监听', async () => {
    await mountPage()
    expect(ipcHandlers['common-job-condition-config-updated']).toBeTypeOf('function')
    wrapper!.unmount()
    wrapper = null
    await flushPromises()
    expect(removeListener).toHaveBeenCalledWith(
      'need-to-check-runtime-dependencies',
      expect.any(Function)
    )
    expect(ipcHandlers['common-job-condition-config-updated']).toBeUndefined()
  })
})
