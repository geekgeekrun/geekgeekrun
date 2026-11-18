import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import { JobMatchMethod, MarkAsNotSuitReason } from '@geekgeekrun/sqlite-plugin/src/enums'
import MarkAsNotSuitRecord from './MarkAsNotSuitRecord.vue'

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
    bossName: '张三',
    experienceName: '3-5年',
    salaryLow: 20,
    salaryHigh: 35,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.BOSS_INACTIVE,
    extInfo: JSON.stringify({
      bossActiveTimeDesc: '本月活跃',
      chosenReasonInUi: { text: 'BOSS长期不活跃' }
    })
  },
  {
    encryptJobId: 'j2',
    companyName: '另一公司',
    jobName: 'Java工程师',
    positionName: '后端开发',
    date: '2024-10-05T00:12:20.000Z',
    bossName: '李四',
    experienceName: '5-10年',
    salaryLow: 30,
    salaryHigh: 50,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT,
    extInfo: JSON.stringify({ salaryDesc: '30-50K', chosenReasonInUi: { text: '薪资偏低' } })
  },
  {
    encryptJobId: 'j3',
    companyName: '第三公司',
    jobName: '测试工程师',
    positionName: '测试',
    date: '2024-10-06T00:12:20.000Z',
    bossName: '王五',
    experienceName: '1-3年',
    salaryLow: 10,
    salaryHigh: 20,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.JOB_NOT_SUIT,
    extInfo: ''
  },
  {
    encryptJobId: 'j4',
    companyName: '第四公司',
    jobName: '运维工程师',
    positionName: '运维',
    date: '2024-10-07T00:12:20.000Z',
    bossName: '赵六',
    experienceName: '3-5年',
    salaryLow: 15,
    salaryHigh: 25,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT,
    extInfo: JSON.stringify({ chosenReasonInUi: { text: '城市不匹配' } })
  },
  {
    encryptJobId: 'j5',
    companyName: '第五公司',
    jobName: '产品经理',
    positionName: '产品',
    date: '2024-10-08T00:12:20.000Z',
    bossName: '孙七',
    experienceName: '5-10年',
    salaryLow: 25,
    salaryHigh: 40,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT,
    extInfo: JSON.stringify({ chosenReasonInUi: { text: '经验不符' } })
  },
  {
    encryptJobId: 'j6',
    companyName: '第六公司',
    jobName: '数据分析师',
    positionName: '数据',
    date: '2024-10-09T00:12:20.000Z',
    bossName: '周八',
    experienceName: '1-3年',
    salaryLow: 12,
    salaryHigh: 22,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT,
    extInfo: JSON.stringify({ chosenReasonInUi: { text: '公司名黑名单' } })
  },
  {
    encryptJobId: 'j7',
    companyName: '第七公司',
    jobName: 'UI设计师',
    positionName: '设计',
    date: '2024-10-10T00:12:20.000Z',
    bossName: '吴九',
    experienceName: '3-5年',
    salaryLow: 14,
    salaryHigh: 24,
    salaryMonth: 0,
    markReason: MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON,
    // extInfo 非法 JSON，验证 formatMarkReason 的容错分支
    extInfo: '{not-valid-json'
  }
]

function paged(data: any[]) {
  return { data, totalItemCount: data.length, pageNo: 1 }
}

function daemonJson(body: unknown) {
  return { ok: true, json: () => Promise.resolve(body) }
}

function mountLib() {
  return mount(MarkAsNotSuitRecord, {
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElPagination: ElPaginationStub,
        ElTag: passthrough('ElTag'),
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

describe('MarkAsNotSuitRecord', () => {
  it('挂载即以初始分页经 SDK 查询 markAsNotSuitRecord', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([])))
    mountLib()
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}/api/records/markAsNotSuitRecord?pageNo=1&pageSize=100`,
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: `Bearer ${TOKEN}` })
      })
    )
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

  it('空数据时不渲染任何行且不崩溃', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([])))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
  })

  it('有数据时逐行渲染，并按 markReason 展示标题与格式化原因', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged(rows)))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(7)
    const text = wrapper.text()
    // 各类原因标题
    expect(text).toContain('BOSS不活跃')
    expect(text).toContain('薪资不合适')
    expect(text).toContain('职位不合适')
    expect(text).toContain('工作地不合适')
    expect(text).toContain('工作经验不合适')
    expect(text).toContain('公司名称不匹配')
    expect(text).toContain('手动标记不合适')
    // formatMarkReason 解析 extInfo 后的详情
    expect(text).toContain('BOSS活跃情况：本月活跃')
    expect(text).toContain('BOSS选项内容：BOSS长期不活跃')
    expect(text).toContain('薪资：30-50K')
    expect(text).toContain('BOSS选项内容：城市不匹配')
    expect(text).toContain('BOSS选项内容：经验不符')
    expect(text).toContain('BOSS选项内容：公司名黑名单')
  })

  it('AI 标记的入口展示匹配度百分比，悬浮内容只有见解/理由', async () => {
    const aiRow = {
      ...rows[0],
      encryptJobId: 'ai1',
      matchMethod: JobMatchMethod.AI,
      aiMatchRecordId: 9,
      aiMatchScore: 82,
      aiMatchExplain: '公司不在期望范围',
      aiMatchReason: '该公司属于外包'
    }
    fetchMock.mockResolvedValue(daemonJson(paged([aiRow])))
    const wrapper = mountLib()
    await flushPromises()

    expect(wrapper.find('.el-tooltip-trigger').text()).toContain('AI匹配度：82%')
    const content = wrapper.find('.el-tooltip-content').text()
    expect(content).toContain('见解：公司不在期望范围')
    expect(content).toContain('理由：该公司属于外包')
    // 匹配度已经放到入口标签上，悬浮里不重复
    expect(content).not.toContain('匹配度')
  })

  it('AI 标记但没有详情记录时，匹配度显示未知、悬浮给出说明', async () => {
    const aiRow = { ...rows[0], encryptJobId: 'ai2', matchMethod: JobMatchMethod.AI }
    fetchMock.mockResolvedValue(daemonJson(paged([aiRow])))
    const wrapper = mountLib()
    await flushPromises()

    expect(wrapper.find('.el-tooltip-trigger').text()).toContain('AI匹配度：未知')
    expect(wrapper.find('.el-tooltip-content').text()).toContain('未保存详细理由')
  })

  it('非 AI 标记不展示 AI 匹配度入口', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([rows[0]])))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.text()).not.toContain('AI匹配度')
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

  it('展示全部不合适原因，并可打开标记时的筛选条件', async () => {
    const row = {
      ...rows[0],
      notSuitReasons: JSON.stringify([
        MarkAsNotSuitReason.BOSS_INACTIVE,
        MarkAsNotSuitReason.JOB_CITY_NOT_SUIT
      ]),
      filterConditionSnapshotId: 'a'.repeat(64),
      filterConditionContent: JSON.stringify({
        schemaVersion: 1,
        sources: [{ type: 'recommend' }],
        jobDetail: { nameRegExp: '前端', matchLogic: 1, notMatchStrategy: 1 },
        city: { values: ['北京', '上海'], notMatchStrategy: 3, scope: 2 },
        salary: {
          low: 20,
          high: 35,
          calculateWay: 1,
          enabled: true,
          notMatchStrategy: 3,
          scope: 2
        },
        workExp: { values: ['3-5年'], notMatchStrategy: 3, scope: 2 },
        company: { allowList: ['某某科技'], blockNameRegExp: '外包', blockStrategy: 1 },
        active: { rangeIndex: 7, rangeText: '本月活跃', strategy: 1 },
        combine: { type: 1, any: null, static: [], skipEmpty: true },
      })
    }
    fetchMock.mockResolvedValue(daemonJson(paged([row])))
    const wrapper = mountLib()
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('BOSS不活跃')
    expect(text).toContain('工作地不合适')
    expect(wrapper.findAll('button').some((b) => b.text() === '查看')).toBe(true)

    const btn = wrapper.findAll('button').find((b) => b.text() === '查看')
    await btn!.trigger('click')
    expect((wrapper.vm as any).filterConditionDrawerVisible).toBe(true)
    expect(wrapper.text()).toContain('期望城市')
    expect(wrapper.text()).toContain('北京、上海')
  })

  it('筛选条件缺失时旧数据仍能展示主原因，查看按钮禁用', async () => {
    fetchMock.mockResolvedValue(daemonJson(paged([rows[0]])))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.text()).toContain('BOSS不活跃')
    const btn = wrapper.findAll('button').find((b) => b.text() === '查看')
    expect(btn?.attributes('disabled')).toBeDefined()
  })

  it('查询抛错时清空表格且不崩溃', async () => {
    fetchMock.mockRejectedValue(new Error('db error'))
    const wrapper = mountLib()
    await flushPromises()
    expect(wrapper.findAll('.el-table__body .el-table-row')).toHaveLength(0)
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'mansr_request_error' })
    )
  })
})
