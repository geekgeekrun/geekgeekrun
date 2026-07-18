import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import StartChatRecord from './StartChatRecord.vue'

// el-table 与 happy-dom 不兼容，用 provide/inject 轻量替身复刻（支持 #default 作用域插槽与 formatter）。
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
const passthrough = (name: string) => ({ name, template: '<div><slot /></div>' })

const invoke = vi.fn()
const send = vi.fn()

const rows = [
  {
    encryptJobId: 'j1',
    companyName: '某某科技',
    jobName: '前端工程师',
    positionName: '前端开发',
    date: '2024-10-04T00:12:20.000Z',
    experienceName: '3-5年',
    salaryLow: 20,
    salaryHigh: 35,
    salaryMonth: 0,
    bossName: '张三',
    bossTitle: 'HR'
  }
]

function res(data: any[]) {
  return { data: { data, totalItemCount: data.length, pageNo: 1, pageSize: 100 } }
}

function mountLib() {
  return mount(StartChatRecord, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElPagination: ElPaginationStub,
        ElDrawer: passthrough('ElDrawer'),
        JobInfoSnapshot: passthrough('JobInfoSnapshot')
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

describe('StartChatRecord', () => {
  it('挂载即以初始分页请求 get-auto-start-chat-record', async () => {
    invoke.mockResolvedValue(res([]))
    mountLib()
    expect(invoke).toHaveBeenCalledWith('get-auto-start-chat-record', { pageNo: 1, pageSize: 100 })
    await flushPromises()
  })

  it('空数据时不渲染任何行且不崩溃', async () => {
    invoke.mockResolvedValue(res([]))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
  })

  it('有数据时逐行渲染，开聊时间格式化为本地时间、薪资拼接', async () => {
    invoke.mockResolvedValue(res(rows))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(1)
    const text = wrapper.text()
    expect(text).toContain('前端工程师')
    expect(text).toContain('20-35k')
    // 日期列被格式化为 YYYY-MM-DD HH:mm:ss
    expect(text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
  })

  it('点击“快照”打开抽屉并选中该行', async () => {
    invoke.mockResolvedValue(res(rows))
    const wrapper = mountLib()
    await flushPromises()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('快照'))
    await btn!.trigger('click')
    const vm = wrapper.vm as any
    expect(vm.drawVisibleModelValue).toBe(true)
    expect(vm.selectedJobInfoForViewSnapshot).toMatchObject({ encryptJobId: 'j1' })
  })

  it('点击“线上”按 encryptJobId 打开线上职位页', async () => {
    invoke.mockResolvedValue(res(rows))
    const wrapper = mountLib()
    await flushPromises()
    invoke.mockClear()
    invoke.mockResolvedValue({})
    const btn = wrapper.findAll('button').find((b) => b.text().includes('线上'))
    await btn!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('open-site-with-boss-cookie', {
      url: 'https://www.zhipin.com/job_detail/j1.html'
    })
  })

  it('点击刷新按钮再次拉取并上报埋点', async () => {
    invoke.mockResolvedValue(res(rows))
    const wrapper = mountLib()
    await flushPromises()
    invoke.mockClear()
    const refreshBtn = wrapper.findAll('button').find((b) => b.text().includes('刷新'))
    await refreshBtn!.trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('get-auto-start-chat-record', { pageNo: 1, pageSize: 100 })
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'start_chat_record_refresh_clicked' })
    )
  })

  it('IPC 抛错时清空表格且不崩溃', async () => {
    invoke.mockRejectedValue(new Error('db error'))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'start_chat_record_request_error' })
    )
  })
})
