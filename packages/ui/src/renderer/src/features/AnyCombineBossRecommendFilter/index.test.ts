import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus, { ElSelect, ElOption } from 'element-plus'
import AnyCombineBossRecommendFilter from './index.vue'
import conditions from '@geekgeekrun/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json'

// CityChooser 依赖复杂的 dialog/tabs，用替身渲染其默认插槽即可
const CityChooserStub = {
  name: 'CityChooser',
  props: ['modelValue', 'gtShowScene', 'multiple'],
  template: '<div class="city-chooser-stub"><slot :show-dialog="() => {}" :model-value="modelValue" /></div>'
}

function mountFilter(modelValue: Record<string, unknown>) {
  return mount(AnyCombineBossRecommendFilter, {
    props: { modelValue },
    global: {
      plugins: [ElementPlus],
      stubs: { CityChooser: CityChooserStub }
    }
  })
}

const emptyModel = {
  cityList: [],
  salaryList: [],
  experienceList: [],
  degreeList: [],
  industryList: [],
  scaleList: []
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AnyCombineBossRecommendFilter', () => {
  it('渲染所有筛选项标签', () => {
    const wrapper = mountFilter({ ...emptyModel })
    const text = wrapper.text()
    for (const label of ['城市', '薪资待遇', '工作经验', '学历要求', '公司行业', '公司规模']) {
      expect(text).toContain(label)
    }
  })

  it('未选择城市时显示占位文案', () => {
    const wrapper = mountFilter({ ...emptyModel })
    expect(wrapper.text()).toContain('未选择城市')
  }, 20_000)

  it('已选择城市时显示所选城市个数', () => {
    const wrapper = mountFilter({ ...emptyModel, cityList: [1, 2, 3] })
    const text = wrapper.text()
    expect(text).toContain('已选择')
    expect(text).toContain('3')
    expect(text).toContain('个城市')
  })

  it('渲染 5 个多选下拉（薪资/经验/学历/行业/规模），均为 multiple 可清空', () => {
    const wrapper = mountFilter({ ...emptyModel })
    const selects = wrapper.findAllComponents(ElSelect)
    expect(selects).toHaveLength(5)
    for (const s of selects) {
      expect(s.props('multiple')).toBe(true)
      expect(s.props('clearable')).toBe(true)
    }
  })

  it('薪资下拉选项过滤掉 code===0 的项', () => {
    const wrapper = mountFilter({ ...emptyModel })
    const expectedSalary = conditions.salaryList.filter((it) => it.code !== 0).length
    // 第一个 ElSelect 即“薪资待遇”，统计其内部 ElOption 组件数量
    const salarySelect = wrapper.findAllComponents(ElSelect)[0]
    const options = salarySelect.findAllComponents(ElOption)
    expect(options).toHaveLength(expectedSalary)
    // 不应包含 code===0 的选项
    const values = options.map((o) => o.props('value'))
    expect(values).not.toContain(0)
  })
})
