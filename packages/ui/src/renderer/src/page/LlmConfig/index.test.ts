import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ElementPlus, { ElDropdown, ElCheckbox, ElMessage, ElForm } from 'element-plus'
import LlmConfig from './index.vue'

// happy-dom 下 ElementPlus 组件会用到 ResizeObserver / scrollIntoView，做无害替身，
// 避免渲染 / 校验滚动时崩溃。
const invoke = vi.fn()
const send = vi.fn()

function stubElectron() {
  vi.stubGlobal('electron', {
    ipcRenderer: {
      invoke,
      send,
      on: vi.fn()
    }
  })
}

function mountPage() {
  return mount(LlmConfig, {
    global: {
      plugins: [ElementPlus]
    }
  })
}

// 每个配置项对应模板里 <div class="flex gap12px">，用它统计条目数量。
function blocks(wrapper: ReturnType<typeof mountPage>) {
  return wrapper.findAll('.gap12px')
}
function blockUrl(block: ReturnType<typeof blocks>[number]) {
  return (block.findAll('input')[0].element as HTMLInputElement).value
}

const savedTwoItems = {
  config: {
    'llm.json': [
      {
        id: 'id-1',
        providerCompleteApiUrl: 'https://api.deepseek.com/v1',
        providerApiSecret: 'secret-1',
        model: 'deepseek-chat',
        reasoningEffort: 'high',
        explanationMaxTokens: 4096,
        serveWeight: 40,
        enabled: true,
        _extra: { enable_thinking: true },
        // 额外无关字段应被忽略（onMounted 只挑已知 key）
        junk: 'should-be-dropped'
      },
      {
        // 缺少 id，onMounted 应补 uuid
        providerCompleteApiUrl: 'https://ark.example.com/v3',
        providerApiSecret: 'secret-2',
        model: 'model-2',
        serveWeight: 60,
        enabled: true
      }
    ]
  }
}

beforeEach(() => {
  invoke.mockReset()
  send.mockReset()
  invoke.mockResolvedValue({ config: {} })
  stubElectron()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn()
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('LlmConfig 页面', () => {
  it('无已保存配置时保留 1 条默认空条目', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('fetch-config-file-content')
    expect(blocks(wrapper)).toHaveLength(1)
  })

  it('onMounted 加载已保存配置并只保留已知字段', async () => {
    invoke.mockResolvedValue(savedTwoItems)
    const wrapper = mountPage()
    await flushPromises()

    const bs = blocks(wrapper)
    expect(bs).toHaveLength(2)
    expect(blockUrl(bs[0])).toBe('https://api.deepseek.com/v1')
    expect(blockUrl(bs[1])).toBe('https://ark.example.com/v3')
    // 无关字段被丢弃：整页文本不含 junk 值
    expect(wrapper.text()).not.toContain('should-be-dropped')
  })

  it('支持推理模型：显示深度思考强度，不再声明不支持推理模型', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.text()).toContain('支持推理模型')
    expect(wrapper.text()).not.toContain('暂不支持推理模型')
    expect(wrapper.text()).toContain('深度思考强度')
  })

  it('保存时保留 reasoningEffort 与 _extra', async () => {
    invoke.mockResolvedValue(savedTwoItems)
    const wrapper = mountPage()
    await flushPromises()

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('确定'))!
    await submitBtn.trigger('click')
    await flushPromises()

    const call = invoke.mock.calls.find((c) => c[0] === 'save-llm-config')
    expect(call).toBeTruthy()
    expect(call![1][0].reasoningEffort).toBe('high')
    expect(call![1][0].explanationMaxTokens).toBe(4096)
    expect(call![1][0]._extra).toEqual({ enable_thinking: true })
  })

  it('解读最大输出 token 默认 4096', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const item = blocks(wrapper)[0]
      .findAll('.el-form-item')
      .find((it) => it.text().includes('解读最大输出 token'))!
    expect((item.find('input').element as HTMLInputElement).value).toBe('4096')
  })

  it('点击“添加备用模型”会追加一条配置项', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(blocks(wrapper)).toHaveLength(1)

    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('添加备用模型'))
    expect(addBtn).toBeTruthy()
    await addBtn!.trigger('click')
    await flushPromises()
    expect(blocks(wrapper)).toHaveLength(2)
  })

  it('删除按钮移除对应条目（removeConfig）', async () => {
    const wrapper = mountPage()
    await flushPromises()
    // 先加到 2 条，并给两条不同 URL
    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('添加备用模型'))!
    await addBtn.trigger('click')
    await flushPromises()

    let bs = blocks(wrapper)
    await bs[0].findAll('input')[0].setValue('https://a.example.com')
    await bs[1].findAll('input')[0].setValue('https://b.example.com')

    // 第 0 条操作列按钮：上移/下移/删除
    const delBtn = bs[0].findAll('button')[2]
    await delBtn.trigger('click')
    await flushPromises()

    bs = blocks(wrapper)
    expect(bs).toHaveLength(1)
    expect(blockUrl(bs[0])).toBe('https://b.example.com')
  })

  it('每条配置的测试按钮调用 llm-config:test 并展示结果', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'llm-config:test') {
        return Promise.resolve({ ok: true, message: '连接成功：ok' })
      }
      return Promise.resolve({ config: {} })
    })
    const wrapper = mountPage()
    await flushPromises()

    const block = blocks(wrapper)[0]
    const formItems = block.findAll('.el-form-item')
    const urlItem = formItems.find((it) => it.text().includes('服务提供商 Base URL'))!
    await urlItem.find('input').setValue('https://api.example.com/v1')
    const modelItem = formItems.find((it) => it.text().includes('要使用的模型'))!
    await modelItem.find('input').setValue('test-model')

    const testBtn = block
      .findAll('button')
      .find((button) => button.attributes('aria-label') === '测试连接')
    expect(testBtn).toBeTruthy()
    await testBtn!.trigger('click')
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith(
      'llm-config:test',
      expect.objectContaining({
        providerCompleteApiUrl: 'https://api.example.com/v1',
        model: 'test-model'
      })
    )
    expect(wrapper.text()).toContain('连接成功：ok')
  })

  it('上移按钮交换相邻条目顺序（moveConfigUp）', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('添加备用模型'))!
    await addBtn.trigger('click')
    await flushPromises()

    let bs = blocks(wrapper)
    await bs[0].findAll('input')[0].setValue('https://a.example.com')
    await bs[1].findAll('input')[0].setValue('https://b.example.com')

    // 第 1 条的第一个按钮为“上移”
    const upBtn = bs[1].findAll('button')[0]
    await upBtn.trigger('click')
    await flushPromises()

    bs = blocks(wrapper)
    expect(blockUrl(bs[0])).toBe('https://b.example.com')
    expect(blockUrl(bs[1])).toBe('https://a.example.com')
  })

  it('下移按钮交换相邻条目顺序（moveConfigDown）', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('添加备用模型'))!
    await addBtn.trigger('click')
    await flushPromises()

    let bs = blocks(wrapper)
    await bs[0].findAll('input')[0].setValue('https://a.example.com')
    await bs[1].findAll('input')[0].setValue('https://b.example.com')

    // 第 0 条的第二个按钮为“下移”
    const downBtn = bs[0].findAll('button')[1]
    await downBtn.trigger('click')
    await flushPromises()

    bs = blocks(wrapper)
    expect(blockUrl(bs[0])).toBe('https://b.example.com')
    expect(blockUrl(bs[1])).toBe('https://a.example.com')
  })

  it('选择配置模板会填充该条目（handlePresetClick）', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const preset = {
      name: '测试模板',
      config: {
        model: 'preset-model',
        providerApiSecret: 'preset-secret',
        providerCompleteApiUrl: 'https://preset.example.com/v1',
        explanationMaxTokens: 8192,
        serveWeight: 55,
        enabled: true
      }
    }
    // dropdown[0] 是顶部“获取 API Secret”，dropdown[1] 是第一条的“配置模板”
    const dropdowns = wrapper.findAllComponents(ElDropdown)
    expect(dropdowns.length).toBeGreaterThanOrEqual(2)
    dropdowns[1].vm.$emit('command', preset)
    await flushPromises()

    const bs = blocks(wrapper)
    const inputs = bs[0].findAll('input')
    expect((inputs[0].element as HTMLInputElement).value).toBe('https://preset.example.com/v1')
    expect((inputs[1].element as HTMLInputElement).value).toBe('preset-model')
    const secretBlock = bs[0]
      .findAll('.el-form-item')
      .find((it) => it.text().includes('从服务提供商处获取的 API Secret'))!
    expect((secretBlock.find('input').element as HTMLInputElement).value).toBe('preset-secret')
    const tokenBlock = bs[0]
      .findAll('.el-form-item')
      .find((it) => it.text().includes('解读最大输出 token'))!
    expect((tokenBlock.find('input').element as HTMLInputElement).value).toBe('8192')
  })

  it('顶部“获取 API Secret”菜单项打开外链（openExternalLink）', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const providerDropdown = wrapper.findAllComponents(ElDropdown)[0]
    providerDropdown.vm.$emit('command', {
      name: 'DeepSeek',
      url: 'https://platform.deepseek.com/'
    })
    await flushPromises()

    expect(send).toHaveBeenCalledWith('open-external-link', 'https://platform.deepseek.com/')
  })

  it('Base URL 校验规则：非法/非 http 协议报错，合法通过', async () => {
    const wrapper = mountPage()
    await flushPromises()
    // 直接取用页面生成的表单规则里的 URL 校验器进行断言。
    const rules = wrapper.findComponent(ElForm).props('rules') as Record<
      string,
      Array<{
        required?: boolean
        validator?: (r: unknown, v: unknown, cb: (m?: unknown) => void) => void
      }>
    >
    const urlRules = rules['0_providerCompleteApiUrl']
    expect(urlRules.some((r) => r.required)).toBe(true)
    const validatorRule = urlRules.find((r) => typeof r.validator === 'function')!
    const run = (value: string) =>
      new Promise<string | undefined>((resolve) => {
        validatorRule.validator!({}, value, (msg?: unknown) =>
          resolve(msg === undefined ? undefined : String(msg))
        )
      })

    expect(await run('not-a-url')).toContain('无效')
    expect(await run('ftp://example.com/v1')).toContain('无效')
    expect(await run('https://valid.example.com/v1')).toBeUndefined()
  })

  it('校验通过后点击“确定”保存配置（save-llm-config）', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await blocks(wrapper)[0].findAll('input')[0].setValue('https://api.deepseek.com/v1')

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('确定'))!
    await submitBtn.trigger('click')
    await flushPromises()

    const call = invoke.mock.calls.find((c) => c[0] === 'save-llm-config')
    expect(call).toBeTruthy()
    expect(call![1]).toHaveLength(1)
    expect(call![1][0].providerCompleteApiUrl).toBe('https://api.deepseek.com/v1')
    expect(call![1][0].explanationMaxTokens).toBe(4096)
  })

  it('多条目且全部禁用时给出告警且不保存', async () => {
    const warnSpy = vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({}) as never)
    const wrapper = mountPage()
    await flushPromises()
    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('添加备用模型'))!
    await addBtn.trigger('click')
    await flushPromises()

    const bs = blocks(wrapper)
    await bs[0].findAll('input')[0].setValue('https://a.example.com')
    await bs[1].findAll('input')[0].setValue('https://b.example.com')

    // 两条都取消启用
    const checkboxes = wrapper.findAllComponents(ElCheckbox)
    expect(checkboxes.length).toBe(2)
    await checkboxes[0].setValue(false)
    await checkboxes[1].setValue(false)

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('确定'))!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(warnSpy).toHaveBeenCalled()
    expect(invoke.mock.calls.find((c) => c[0] === 'save-llm-config')).toBeFalsy()
  })

  it('点击“取消”通知主进程关闭窗口', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const cancelBtn = wrapper.findAll('button').find((b) => b.text().trim() === '取消')!
    await cancelBtn.trigger('click')
    expect(send).toHaveBeenCalledWith('close-llm-config')
  })
})
