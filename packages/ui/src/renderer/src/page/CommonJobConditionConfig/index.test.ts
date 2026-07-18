import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import ElementPlus, { ElInputNumber } from 'element-plus'
import { JobDetailRegExpMatchLogic, SalaryCalculateWay } from '@geekgeekrun/sqlite-plugin/src/enums'
import CommonJobConditionConfig from './index.vue'

const invoke = vi.fn()
const send = vi.fn()

function stubElectron() {
  vi.stubGlobal('electron', {
    ipcRenderer: { invoke, send, on: vi.fn() }
  })
}

// happy-dom 下 el-select 渲染极慢，用轻量替身透传默认插槽，并保留 change/update
// 事件以便断言下拉切换逻辑；CityChooser 依赖复杂 dialog，用替身渲染默认插槽。
const CityChooserStub = {
  name: 'CityChooser',
  props: ['modelValue'],
  template:
    '<div class="city-chooser-stub"><slot :model-value="modelValue" :show-dialog="() => {}" :clear-value="() => {}" /></div>'
}
const ElSelectStub = defineComponent({
  name: 'ElSelect',
  props: ['modelValue'],
  emits: ['update:modelValue', 'change'],
  setup(_, { slots }) {
    return () => h('div', { class: 'el-select-stub' }, slots.default?.())
  }
})
const ElOptionStub = {
  name: 'ElOption',
  props: ['value', 'label'],
  template: '<div class="el-option-stub"><slot /></div>'
}
// el-tooltip 使用 popper/teleport，测试中只需其触发区默认插槽。
const ElTooltipStub = {
  name: 'ElTooltip',
  template: '<div class="el-tooltip-stub"><slot /></div>'
}
// 真实 el-dropdown 会把 popper-options / trigger-keys 等对象作为属性下发到根元素，
// happy-dom 的 setAttribute 无法字符串化这些对象而抛错并中断兄弟节点 patch。
// 用替身保留 command 事件即可断言模板下拉逻辑。
const ElDropdownStub = defineComponent({
  name: 'ElDropdown',
  emits: ['command'],
  setup(_, { slots }) {
    return () => h('div', { class: 'el-dropdown-stub' }, [slots.default?.(), slots.dropdown?.()])
  }
})
const ElDropdownMenuStub = { name: 'ElDropdownMenu', template: '<div><slot /></div>' }
const ElDropdownItemStub = {
  name: 'ElDropdownItem',
  props: ['command'],
  template: '<div class="el-dropdown-item-stub"><slot /></div>'
}

function mountPage() {
  return mount(CommonJobConditionConfig, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        CityChooser: CityChooserStub,
        ElSelect: ElSelectStub,
        ElOption: ElOptionStub,
        ElTooltip: ElTooltipStub,
        ElDropdown: ElDropdownStub,
        ElDropdownMenu: ElDropdownMenuStub,
        ElDropdownItem: ElDropdownItemStub
      }
    }
  })
}

const savedConfig = {
  config: {
    'common-job-condition-config.json': {
      expectCompanies: ['腾讯', '阿里'],
      expectCityList: ['北京', '上海'],
      jobDetailRegExpMatchLogic: JobDetailRegExpMatchLogic.SOME,
      expectJobNameRegExpStr: 'java',
      expectJobTypeRegExpStr: 'backend',
      expectJobDescRegExpStr: 'k8s',
      expectSalaryCalculateWay: SalaryCalculateWay.MONTH_SALARY,
      expectSalaryHigh: 30,
      expectSalaryLow: 20,
      blockCompanyNameRegExpStr: '外包'
    }
  }
}

// textarea 顺序：期望公司(0)、不期望公司正则(1)、职位名称(2)、职位类型(3)、职位描述(4)
function textareaValues(wrapper: ReturnType<typeof mountPage>) {
  return wrapper.findAll('textarea').map((t) => (t.element as HTMLTextAreaElement).value)
}
function gtagSent(name: string) {
  return send.mock.calls.some((c) => c[0] === 'gtag' && (c[1] as { name?: string })?.name === name)
}
function savePayload() {
  return invoke.mock.calls.find((c) => c[0] === 'save-common-job-condition-config')?.[1]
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

describe('CommonJobConditionConfig 页面', () => {
  it('挂载时拉取并回填已保存配置', async () => {
    invoke.mockResolvedValue(savedConfig)
    const wrapper = mountPage()
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('fetch-config-file-content')
    const vals = textareaValues(wrapper)
    // expectCompanies 数组回填时以逗号连接
    expect(vals[0]).toBe('腾讯,阿里')
    expect(vals[1]).toBe('外包')
    expect(vals[2]).toBe('java')
    expect(vals[3]).toBe('backend')
    expect(vals[4]).toBe('k8s')
    // 已选城市以 el-tag 渲染
    expect(wrapper.text()).toContain('北京')
    expect(wrapper.text()).toContain('上海')
  })

  it('无已保存配置时使用默认空值', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(textareaValues(wrapper)[0]).toBe('')
    expect(wrapper.text()).toContain('当前未选择任何期望城市')
  })

  it('保存时将期望公司拆分为数组并通知主进程', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.findAll('textarea')[0].setValue('X, Y ,Z')
    const saveBtn = wrapper.findAll('button').find((b) => b.text().trim() === '保存')!
    await saveBtn.trigger('click')
    await flushPromises()

    const payload = savePayload()
    expect(payload).toBeTruthy()
    expect(payload.expectCompanies).toEqual(['X', 'Y', 'Z'])
    expect(send).toHaveBeenCalledWith('common-job-condition-config-done')
  })

  it('期望公司为空时保存为默认空数组', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const saveBtn = wrapper.findAll('button').find((b) => b.text().trim() === '保存')!
    await saveBtn.trigger('click')
    await flushPromises()

    expect(savePayload().expectCompanies).toEqual([])
  })

  it('点击取消关闭窗口', async () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mountPage()
    await flushPromises()

    const cancelBtn = wrapper.findAll('button').find((b) => b.text().trim() === '取消')!
    await cancelBtn.trigger('click')
    expect(closeSpy).toHaveBeenCalled()
  })

  it('选择“公司列表模板”填充期望公司', async () => {
    const wrapper = mountPage()
    await flushPromises()

    wrapper.findAllComponents(ElDropdownStub)[0].vm.$emit('command', {
      name: '示例',
      value: '公司甲,公司乙'
    })
    await flushPromises()
    expect(textareaValues(wrapper)[0]).toBe('公司甲,公司乙')
    expect(gtagSent('expect_company_tpl_clicked')).toBe(true)
  })

  it('选择“不期望公司正则模板”填充屏蔽正则', async () => {
    const wrapper = mountPage()
    await flushPromises()

    wrapper.findAllComponents(ElDropdownStub)[1].vm.$emit('command', {
      name: '京东系',
      value: '京东|达达'
    })
    await flushPromises()
    expect(textareaValues(wrapper)[1]).toBe('京东|达达')
    expect(gtagSent('bcn_reg_exp_tpl_clicked')).toBe(true)
  })

  it('选择“职位详情筛选模板”批量填充职位正则', async () => {
    const wrapper = mountPage()
    await flushPromises()

    wrapper.findAllComponents(ElDropdownStub)[2].vm.$emit('command', {
      name: '后端',
      config: {
        expectJobNameRegExpStr: 'nn',
        expectJobTypeRegExpStr: 'tt',
        expectJobDescRegExpStr: 'dd',
        jobDetailRegExpMatchLogic: JobDetailRegExpMatchLogic.SOME
      }
    })
    await flushPromises()
    const vals = textareaValues(wrapper)
    expect(vals[2]).toBe('nn')
    expect(vals[3]).toBe('tt')
    expect(vals[4]).toBe('dd')
    expect(gtagSent('expect_job_filter_tpl_clicked')).toBe(true)
  })

  it('切换薪资计算方式触发对应处理器', async () => {
    const wrapper = mountPage()
    await flushPromises()
    // selects[0] 为薪资计算方式
    wrapper.findAllComponents(ElSelectStub)[0].vm.$emit('change', SalaryCalculateWay.MONTH_SALARY)
    await flushPromises()
    expect(gtagSent('expect_salary_calculate_way_changed')).toBe(true)
  })

  it('切换职位正则匹配逻辑触发埋点', async () => {
    const wrapper = mountPage()
    await flushPromises()
    // selects[1] 为职位正则匹配逻辑
    wrapper.findAllComponents(ElSelectStub)[1].vm.$emit('change', JobDetailRegExpMatchLogic.SOME)
    await flushPromises()
    expect(gtagSent('job_detail_re_ml_change')).toBe(true)
  })

  it('修改薪资上下限触发范围校正处理器', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const numbers = wrapper.findAllComponents(ElInputNumber)
    // [0] 下限，[1] 上限
    numbers[1].vm.$emit('change', 30, null)
    numbers[0].vm.$emit('change', 40, null)
    await flushPromises()
    expect(gtagSent('expect_salary_high_changed')).toBe(true)
    expect(gtagSent('expect_salary_low_changed')).toBe(true)
  })

  it('期望公司失焦时规范化逗号分隔字符串', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const expectCompaniesTa = wrapper.findAll('textarea')[0]
    await expectCompaniesTa.setValue('甲，乙, 甲 ,')
    await expectCompaniesTa.trigger('blur')
    await flushPromises()
    expect((expectCompaniesTa.element as HTMLTextAreaElement).value).toBe('甲,乙,甲')
  })

  it('屏蔽正则/职位名称失焦时去除首尾空白', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const [, blockTa, jobNameTa, jobTypeTa, jobDescTa] = wrapper.findAll('textarea')
    await blockTa.setValue('  京东  ')
    await blockTa.trigger('blur')
    await jobNameTa.setValue('  java  ')
    await jobNameTa.trigger('blur')
    await jobTypeTa.setValue('  backend  ')
    await jobTypeTa.trigger('blur')
    await jobDescTa.setValue('  k8s  ')
    await jobDescTa.trigger('blur')
    await flushPromises()
    expect((blockTa.element as HTMLTextAreaElement).value).toBe('京东')
    expect((jobNameTa.element as HTMLTextAreaElement).value).toBe('java')
    expect((jobTypeTa.element as HTMLTextAreaElement).value).toBe('backend')
    expect((jobDescTa.element as HTMLTextAreaElement).value).toBe('k8s')
  })
})
