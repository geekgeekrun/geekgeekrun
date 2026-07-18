import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import CompanyLibrary from './CompanyLibrary.vue'

// el-table 与 happy-dom 不兼容，用 provide/inject 轻量替身复刻（支持列 formatter）。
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
  setup(props, { slots, expose }) {
    expose({ setScrollTop: () => {} })
    return () => {
      const data = props.data ?? []
      const header = h('div', { class: 'el-table-header' }, slots.default?.())
      if (!data.length) {
        return h('div', { class: 'el-table-stub' }, [
          header,
          h('div', { class: 'el-table-empty' }, slots.empty?.())
        ])
      }
      return h('div', { class: 'el-table-stub' }, [
        header,
        h(
          'div',
          { class: 'el-table__body' },
          data.map((row, $index) =>
            h(RowProvider, { ctx: { row, $index }, key: $index }, { default: slots.default })
          )
        )
      ])
    }
  }
})
const ElTableColumnStub = defineComponent({
  name: 'ElTableColumn',
  props: {
    prop: String,
    label: String,
    width: [String, Number],
    fixed: [String, Boolean],
    formatter: Function
  },
  setup(props, { slots }) {
    return () => {
      const ctx = inject<{ row: any; $index: number } | null>(ROW_CTX, null)
      if (!ctx) {
        return h('div', { class: 'el-table-col-header' }, slots.header?.() ?? props.label ?? '')
      }
      let content: any
      if (slots.default) {
        content = slots.default({ row: ctx.row, $index: ctx.$index })
      } else if (props.formatter) {
        content = String(
          props.formatter(ctx.row, {}, props.prop ? ctx.row?.[props.prop] : undefined) ?? ''
        )
      } else {
        content = String(ctx.row?.[props.prop as string] ?? '')
      }
      return h('div', { class: 'el-table-cell' }, content)
    }
  }
})
const ElPaginationStub = defineComponent({
  name: 'ElPagination',
  props: ['currentPage', 'pageSize', 'pageSizes', 'total', 'disabled', 'layout', 'small'],
  emits: ['update:currentPage', 'update:pageSize', 'size-change', 'current-change'],
  setup(props) {
    return () => h('div', { class: 'el-pagination-stub' }, `total:${props.total}`)
  }
})

const invoke = vi.fn()
const send = vi.fn()

function pagedRes(rows: any[]) {
  return { data: { data: rows, totalItemCount: rows.length, pageNo: 1, pageSize: 100 } }
}

const rows = [
  {
    encryptCompanyId: 'c1',
    name: '某某科技',
    scaleLow: 100,
    scaleHigh: 499,
    industryName: '互联网',
    stageName: 'B轮'
  },
  {
    encryptCompanyId: 'c2',
    name: '另一公司',
    scaleLow: null,
    scaleHigh: null,
    industryName: '金融',
    stageName: '已上市'
  }
]

function mountLib() {
  return mount(CompanyLibrary, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElPagination: ElPaginationStub
      }
    }
  })
}

beforeEach(() => {
  invoke.mockReset()
  send.mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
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

describe('CompanyLibrary', () => {
  it('挂载即以初始分页请求 get-company-library', async () => {
    invoke.mockResolvedValue(pagedRes([]))
    mountLib()
    expect(invoke).toHaveBeenCalledWith('get-company-library', { pageNo: 1, pageSize: 100 })
    await flushPromises()
  })

  it('空数据时不渲染任何行且不崩溃', async () => {
    invoke.mockResolvedValue(pagedRes([]))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
  })

  it('有数据时逐行渲染，且公司规模列经 formatCompanyScale 格式化', async () => {
    invoke.mockResolvedValue(pagedRes(rows))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(2)
    const text = wrapper.text()
    expect(text).toContain('某某科技')
    expect(text).toContain('互联网')
    expect(text).toContain('B轮')
    // formatCompanyScale(100, 499) => '100-499人'；两端为空 => ''
    expect(text).toContain('100-499人')
  })

  it('点击刷新按钮再次拉取并上报埋点', async () => {
    invoke.mockResolvedValue(pagedRes(rows))
    const wrapper = mountLib()
    await flushPromises()
    invoke.mockClear()
    const refreshBtn = wrapper.findAll('button').find((b) => b.text().includes('刷新'))
    await refreshBtn!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('get-company-library', { pageNo: 1, pageSize: 100 })
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'company_library_refresh_clicked' })
    )
  })

  it('分页 size-change 事件触发重新拉取', async () => {
    invoke.mockResolvedValue(pagedRes(rows))
    const wrapper = mountLib()
    await flushPromises()
    invoke.mockClear()
    await wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('size-change', 200)
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('get-company-library', expect.any(Object))
  })

  it('IPC 抛错时清空表格且不崩溃', async () => {
    invoke.mockRejectedValue(new Error('db error'))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'company_library_request_error' })
    )
  })
})
