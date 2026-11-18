import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import { JobMatchMethod } from '@geekgeekrun/sqlite-plugin/src/enums'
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
// 悬浮内容在真实组件里是 teleport 出去的；测试里把触发内容与悬浮内容分开渲染，便于分别断言
const ElTooltipStub = defineComponent({
  name: 'ElTooltip',
  props: ['placement', 'showAfter'],
  setup(_, { slots }) {
    return () =>
      h('div', { class: 'el-tooltip-stub' }, [
        h('div', { class: 'el-tooltip-trigger' }, slots.default?.()),
        h('div', { class: 'el-tooltip-content' }, slots.content?.())
      ])
  }
})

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
    date: '2024-10-04T00:12:20.000Z',
    experienceName: '3-5年',
    salaryLow: 20,
    salaryHigh: 35,
    salaryMonth: 0,
    bossName: '张三',
    bossTitle: 'HR'
  }
]

function paged(data: any[]) {
  return { data, totalItemCount: data.length, pageNo: 1 }
}

function daemonJson(body: unknown) {
  return { ok: true, json: () => Promise.resolve(body) }
}

function mountLib() {
  return mount(StartChatRecord, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElPagination: ElPaginationStub,
        ElTooltip: ElTooltipStub,
        ElDrawer: passthrough('ElDrawer'),
        JobInfoSnapshot: passthrough('JobInfoSnapshot')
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

describe('StartChatRecord', () => {
  it('挂载即以初始分页经 SDK 查询 autoStartChatRecord', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([])))
    mountLib()
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}/api/records/autoStartChatRecord?pageNo=1&pageSize=100`,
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

  it('有数据时逐行渲染，开聊时间格式化为本地时间、薪资拼接', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(1)
    const text = wrapper.text()
    expect(text).toContain('前端工程师')
    expect(text).toContain('20-35K')
    // 日期列被格式化为 YYYY-MM-DD HH:mm:ss
    expect(text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
  })

  it('元/月、元/周、元/时按对应单位展示薪资', async () => {
    const typedRows = [
      { ...rows[0], encryptJobId: 'month', salaryType: 2, salaryLow: 10000, salaryHigh: 15000, salaryMonth: null },
      { ...rows[0], encryptJobId: 'week', salaryType: 3, salaryLow: 1000, salaryHigh: 1200, salaryMonth: null },
      { ...rows[0], encryptJobId: 'hour', salaryType: 5, salaryLow: 100, salaryHigh: 500, salaryMonth: null }
    ]
    fetchMock.mockResolvedValue(daemonJson(paged(typedRows)))
    const wrapper = mountLib()
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('10000-15000元/月')
    expect(text).toContain('1000-1200元/周')
    expect(text).toContain('100-500元/时')
  })

  it('AI 匹配的记录展示匹配度入口与悬浮详情，非 AI 记录单元格为空', async () => {
    const aiRow = {
      ...rows[0],
      encryptJobId: 'ai1',
      matchMethod: JobMatchMethod.AI,
      aiMatchRecordId: 9,
      aiMatchScore: 88,
      aiMatchExplain: '列表字段全部符合',
      aiMatchReason: '公司、经验、薪资都在范围内'
    }
    const regexRow = { ...rows[0], encryptJobId: 'j2' }
    fetchMock.mockResolvedValue(daemonJson(paged([aiRow, regexRow])))
    const wrapper = mountLib()
    await flushPromises()

    const triggers = wrapper.findAll('.el-tooltip-trigger')
    expect(triggers).toHaveLength(1)
    expect(triggers[0].text()).toContain('AI匹配度：88%')
    const content = wrapper.find('.el-tooltip-content').text()
    expect(content).toContain('见解：列表字段全部符合')
    expect(content).toContain('理由：公司、经验、薪资都在范围内')
  })

  it('点击“查看”打开开聊时的筛选条件', async () => {
    const row = {
      ...rows[0],
      filterConditionSnapshotId: 'a'.repeat(64),
      filterConditionContent: JSON.stringify({
        schemaVersion: 2,
        llmFilter: { matchType: 'regex', enabled: false, prompt: '' },
        sources: [{ type: 'recommend' }],
        city: { values: ['北京', '上海'], notMatchStrategy: 3, scope: 2 }
      })
    }
    fetchMock.mockResolvedValue(daemonJson(paged([row])))
    const wrapper = mountLib()
    await flushPromises()

    const btn = wrapper.findAll('button').find((b) => b.text().includes('查看'))
    await btn!.trigger('click')
    await flushPromises()

    const vm = wrapper.vm as any
    expect(vm.filterConditionDrawerVisible).toBe(true)
    expect(vm.selectedFilterCondition).toContain('"schemaVersion"')
    // 抽屉里的 FilterConditionViewer 已把快照渲染成分节内容
    expect(wrapper.text()).toContain('期望城市')
    expect(wrapper.text()).toContain('北京、上海')
  })

  it('点击“快照”打开抽屉并选中该行', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('快照'))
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

  it('点击刷新按钮再次拉取并上报埋点', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    fetchMock.mockClear()
    const refreshBtn = wrapper.findAll('button').find((b) => b.text().includes('刷新'))
    await refreshBtn!.trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}/api/records/autoStartChatRecord?pageNo=1&pageSize=100`,
      expect.anything()
    )
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'start_chat_record_refresh_clicked' })
    )
  })

  it('查询抛错时清空表格且不崩溃', async () => {
    fetchMock.mockRejectedValue(new Error('db error'))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'start_chat_record_request_error' })
    )
  })

  it('守护进程未启动（endpoint 为 null）时清空表格且上报错误', async () => {
    getDaemonEndpoint.mockResolvedValue(null)
    const wrapper = mountLib()
    await flushPromises()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'start_chat_record_request_error' })
    )
  })
})
