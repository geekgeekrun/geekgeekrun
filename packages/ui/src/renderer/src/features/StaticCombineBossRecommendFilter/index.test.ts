import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import StaticCombineBossRecommendFilter from './index.vue'

// el-table 内部使用与 happy-dom 不兼容的 MutationObserver，无法直接渲染。
// 用 provide/inject 复刻一个“够用”的表格替身：按 data 渲染每行，并把
// { row, $index } 透传给各列的 #default 作用域插槽。
const ROW_CTX = Symbol('rowCtx')
const RowProvider = defineComponent({
  name: 'RowProvider',
  props: { ctx: { type: Object, required: true } },
  setup(props, { slots }) {
    provide(ROW_CTX, props.ctx)
    return () => h('div', { class: 'el-table-row' }, slots.default?.())
  }
})
const ElTableStub = defineComponent({
  name: 'ElTable',
  props: { data: { type: Array, default: () => [] } },
  setup(props, { slots }) {
    return () => {
      const data = props.data ?? []
      if (!data.length) {
        return h('div', { class: 'el-table-empty' }, slots.empty?.())
      }
      return h(
        'div',
        { class: 'el-table__body' },
        data.map((row, $index) =>
          h(RowProvider, { ctx: { row, $index }, key: $index }, { default: slots.default })
        )
      )
    }
  }
})
const ElTableColumnStub = defineComponent({
  name: 'ElTableColumn',
  props: { prop: String, label: String, width: [String, Number], resizable: Boolean, fixed: [String, Boolean] },
  setup(props, { slots }) {
    return () => {
      const ctx = inject<{ row: any; $index: number } | null>(ROW_CTX, null)
      if (!ctx) {
        return h('div', { class: 'el-table-col-header' }, slots.header?.() ?? props.label ?? '')
      }
      const content = slots.default
        ? slots.default({ row: ctx.row, $index: ctx.$index })
        : String(ctx.row?.[props.prop as string] ?? '')
      return h('div', { class: 'el-table-cell' }, content)
    }
  }
})

const CityChooserStub = {
  name: 'CityChooser',
  props: ['modelValue', 'gtShowScene', 'multiple'],
  template: '<div class="city-chooser-stub"><slot :show-dialog="() => {}" :model-value="modelValue" /></div>'
}
// 本组件不测下拉行为，用轻量替身替代 el-select，避免 happy-dom 下 el-select
// 大量渲染导致的超时（每行含 6 个下拉）。
const passthrough = (name: string) => ({ name, template: '<div><slot /></div>' })

function mountFilter(modelValue: unknown[]) {
  return mount(StaticCombineBossRecommendFilter, {
    props: { modelValue },
    global: {
      plugins: [ElementPlus],
      stubs: {
        CityChooser: CityChooserStub,
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElSelect: passthrough('ElSelect'),
        ElOption: passthrough('ElOption'),
        ElOptionGroup: passthrough('ElOptionGroup')
      }
    }
  })
}

function newCond(over: Record<string, unknown> = {}) {
  return { salary: null, experience: null, degree: null, industry: null, scale: null, ...over }
}

beforeEach(() => {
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
  vi.unstubAllGlobals()
})

describe('StaticCombineBossRecommendFilter', () => {
  it('modelValue 为空时表格显示空状态提示', () => {
    const wrapper = mountFilter([])
    expect(wrapper.text()).toContain('列表中没有条件')
  })

  it('挂载时修正拼写错误字段 scaleList -> scale', () => {
    const model: any[] = [{ salary: 10, scaleList: 305 }]
    mountFilter(model)
    expect(model[0].scale).toBe(305)
    expect(model[0].scaleList).toBeUndefined()
  })

  it('点击“添加条件”会向 modelValue 追加一条新空条件', async () => {
    const model: any[] = []
    const wrapper = mountFilter(model)
    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('添加条件'))
    expect(addBtn).toBeTruthy()
    await addBtn!.trigger('click')
    expect(model).toHaveLength(1)
    expect(model[0]).toMatchObject({
      salary: null,
      experience: null,
      degree: null,
      industry: null,
      scale: null
    })
  })

  it('存在重复条件时显示重复合并提示', () => {
    const wrapper = mountFilter([newCond({ salary: 10 }), newCond({ salary: 10 })])
    expect(wrapper.text()).toContain('存在重复项')
  })

  it('无重复条件时不显示重复合并提示', () => {
    const wrapper = mountFilter([newCond({ salary: 10 }), newCond({ salary: 20 })])
    expect(wrapper.text()).not.toContain('存在重复项')
  })

  it('点击行内“删除”按钮移除对应条件（removeCondition 逻辑）', async () => {
    const model: any[] = [newCond({ salary: 10 }), newCond({ salary: 20 })]
    const wrapper = mountFilter(model)
    const rows = wrapper.findAll('.el-table__body .el-table-row')
    expect(rows.length).toBe(2)
    // 操作列在第一列，其按钮顺序：上移 / 下移 / 删除（其后才是城市列的“选择”按钮）
    const firstRowButtons = rows[0].findAll('button')
    const delBtn = firstRowButtons[2]
    await delBtn.trigger('click')
    expect(model).toHaveLength(1)
    expect(model[0].salary).toBe(20)
  })

  it('点击行内“上移”按钮交换相邻条件顺序（moveConditionUp 逻辑）', async () => {
    const model: any[] = [newCond({ salary: 10 }), newCond({ salary: 20 })]
    const wrapper = mountFilter(model)
    const rows = wrapper.findAll('.el-table__body .el-table-row')
    // 第二行的第一个按钮为“上移”（第一行的上移被禁用）
    const secondRowUp = rows[1].findAll('button')[0]
    await secondRowUp.trigger('click')
    expect(model[0].salary).toBe(20)
    expect(model[1].salary).toBe(10)
  })
})
