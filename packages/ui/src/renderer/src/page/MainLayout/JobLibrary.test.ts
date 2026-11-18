import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import JobLibrary from './JobLibrary.vue'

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
// 抽屉 / 对话框依赖 teleport，替身直接透传默认插槽内容便于断言。
const passthrough = (name: string) => ({ name, template: '<div><slot /></div>' })

const invoke = vi.fn()
const send = vi.fn()
// 数据查询已切到守护进程 HTTP SDK：mock 发现服务（window.api）与 fetch。
const ENDPOINT = 'http://127.0.0.1:59999'
const TOKEN = 'test-token'
const getDaemonEndpoint = vi.fn()
const fetchMock = vi.fn()

const rows = [
  {
    encryptJobId: 'j1',
    companyName: '某某科技',
    jobName: '前端工程师',
    positionName: '前端开发',
    experienceName: '3-5年',
    salaryLow: 20,
    salaryHigh: 35,
    salaryMonth: 14,
    bossName: '张三',
    bossTitle: 'HR'
  }
]

function mountLib() {
  return mount(JobLibrary, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElPagination: ElPaginationStub,
        ElDrawer: passthrough('ElDrawer'),
        ElDialog: passthrough('ElDialog'),
        JobInfoSnapshot: passthrough('JobInfoSnapshot'),
        JobInfoHistoryList: passthrough('JobInfoHistoryList')
      }
    }
  })
}

function paged(data: any[]) {
  return { data, totalItemCount: data.length, pageNo: 1 }
}

function daemonJson(body: unknown) {
  return { ok: true, json: () => Promise.resolve(body) }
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
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => ({}) as any)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('JobLibrary', () => {
  it('挂载即以初始分页经 SDK 查询 jobLibrary', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([])))
    mountLib()
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}/api/records/jobLibrary?pageNo=1&pageSize=100`,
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

  it('有数据时逐行渲染，薪资列拼接月数', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(1)
    const text = wrapper.text()
    expect(text).toContain('前端工程师')
    expect(text).toContain('20-35K')
    expect(text).toContain('14薪')
    expect(text).toContain('张三')
  })

  it('日薪与面议按类型回显', async () => {
    fetchMock.mockResolvedValue(
      daemonJson(
        paged([
          {
            ...rows[0],
            encryptJobId: 'j-day',
            salaryType: 4,
            salaryLow: 1000,
            salaryHigh: 1200,
            salaryMonth: 0
          },
          {
            ...rows[0],
            encryptJobId: 'j-negotiable',
            salaryType: null,
            salaryLow: null,
            salaryHigh: null,
            salaryMonth: null,
            salaryDesc: '面议'
          },
          {
            ...rows[0],
            encryptJobId: 'j-month',
            salaryType: 2,
            salaryLow: 10000,
            salaryHigh: 15000,
            salaryMonth: null,
            salaryDesc: null
          },
          {
            ...rows[0],
            encryptJobId: 'j-week',
            salaryType: 3,
            salaryLow: 1000,
            salaryHigh: 1200,
            salaryMonth: null,
            salaryDesc: null
          },
          {
            ...rows[0],
            encryptJobId: 'j-hour',
            salaryType: 5,
            salaryLow: 100,
            salaryHigh: 500,
            salaryMonth: null,
            salaryDesc: null
          }
        ])
      )
    )
    const wrapper = mountLib()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('1000-1200元/天')
    expect(text).toContain('10000-15000元/月')
    expect(text).toContain('1000-1200元/周')
    expect(text).toContain('100-500元/时')
    expect(text).toContain('面议')
    expect(text).not.toContain('1000-1200k')
  })

  it('点击“最新快照”打开抽屉并选中该行', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('最新快照'))
    await btn!.trigger('click')
    const vm = wrapper.vm as any
    expect(vm.drawVisibleModelValue).toBe(true)
    expect(vm.selectedJobInfoForViewSnapshot).toMatchObject({ encryptJobId: 'j1' })
  })

  it('点击“线上”按 encryptJobId 打开线上职位页', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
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

  it('点击“变更记录”无历史时提示且不打开对话框', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/records/job-history/')) return Promise.resolve(daemonJson([]))
      return Promise.resolve(daemonJson(paged(rows)))
    })
    const wrapper = mountLib()
    await flushPromises()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('变更记录'))
    await btn!.trigger('click')
    await flushPromises()
    expect(ElMessage.warning).toHaveBeenCalled()
    expect((wrapper.vm as any).historyDialogVisibleModelValue).toBe(false)
  })

  it('点击“变更记录”有历史时打开对话框并写入解析后的历史', async () => {
    const history = [
      {
        id: 1,
        encryptJobId: 'j1',
        updateTime: '2024-10-04T00:12:20.941Z',
        dataAsJson: JSON.stringify({ salaryDesc: '25-40K', jobName: '前端工程师' })
      }
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/records/job-history/')) return Promise.resolve(daemonJson(history))
      return Promise.resolve(daemonJson(paged(rows)))
    })
    const wrapper = mountLib()
    await flushPromises()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('变更记录'))
    await btn!.trigger('click')
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.historyDialogVisibleModelValue).toBe(true)
    expect(vm.selectedJobHistory).toHaveLength(1)
    // dataAsJson 被展开合并，且注入 __ggr_updateTime
    expect(vm.selectedJobHistory[0].salaryDesc).toBe('25-40K')
    expect(vm.selectedJobHistory[0].__ggr_updateTime).toBe('2024-10-04T00:12:20.941Z')
  })

  it('查询抛错时清空表格且不崩溃', async () => {
    fetchMock.mockRejectedValue(new Error('db error'))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'job_library_request_error' })
    )
  })
})
