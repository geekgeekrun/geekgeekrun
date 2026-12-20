import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import BossLibrary from './BossLibrary.vue'

// el-table 内部依赖与 happy-dom 不兼容的 MutationObserver，用 provide/inject 轻量替身复刻：
// 渲染表头（列 label / #header）+ 每条 data 一行（列 #default 作用域 / formatter / prop 回退）。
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
// 数据查询已切到守护进程 HTTP SDK：mock 发现服务（window.api）与 fetch。
const ENDPOINT = 'http://127.0.0.1:59999'
const TOKEN = 'test-token'
const getDaemonEndpoint = vi.fn()
const fetchMock = vi.fn()

function paged(rows: any[]) {
  return { data: rows, totalItemCount: rows.length, pageNo: 1 }
}

function daemonJson(body: unknown) {
  return { ok: true, json: () => Promise.resolve(body) }
}

const rows = [
  { encryptBossId: 'b1', companyName: '某某科技', name: '张三', title: 'HR' },
  { encryptBossId: 'b2', companyName: '另一公司', name: '李四', title: '技术负责人' }
]

function mountLib() {
  return mount(BossLibrary, {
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
  fetchMock.mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
  vi.stubGlobal('api', { getDaemonEndpoint })
  getDaemonEndpoint.mockResolvedValue({
    endpoint: ENDPOINT,
    token: TOKEN,
    pid: 1234,
    version: 'test'
  })
  vi.stubGlobal('fetch', fetchMock)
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

describe('BossLibrary', () => {
  it('挂载即以初始分页经 SDK 查询 bossLibrary', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([])))
    mountLib()
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}/api/records/bossLibrary?pageNo=1&pageSize=100`,
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: `Bearer ${TOKEN}` })
      })
    )
  })

  it('空数据时不渲染任何行且不崩溃', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([])))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
  })

  it('有数据时逐行渲染公司 / BOSS / 身份', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(2)
    const text = wrapper.text()
    expect(text).toContain('某某科技')
    expect(text).toContain('张三')
    expect(text).toContain('HR')
    expect(text).toContain('李四')
    expect(text).toContain('技术负责人')
  })

  it('点击刷新按钮再次拉取并上报埋点', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    fetchMock.mockClear()
    const refreshBtn = wrapper.findAll('button').find((b) => b.text().includes('刷新'))
    expect(refreshBtn).toBeTruthy()
    await refreshBtn!.trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}/api/records/bossLibrary?pageNo=1&pageSize=100`,
      expect.anything()
    )
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'boss_library_refresh_clicked' })
    )
  })

  it('分页 current-change 事件触发重新拉取', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    fetchMock.mockClear()
    await wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('current-change', 2)
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/records/bossLibrary?'),
      expect.anything()
    )
  })

  it('查询抛错时清空表格且不崩溃', async () => {
    fetchMock.mockRejectedValue(new Error('db error'))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'boss_library_request_error' })
    )
  })
})
