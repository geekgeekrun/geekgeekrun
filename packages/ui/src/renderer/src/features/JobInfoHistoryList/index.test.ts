import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, provide, inject } from 'vue'
import ElementPlus from 'element-plus'
import JobInfoHistoryList from './index.vue'

// el-table 内部 MutationObserver 与 happy-dom 不兼容，用替身复刻：
// 渲染一行表头（列的 #header 作用域）+ 每条 data 的行（列的 #default 作用域）。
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
  props: { prop: String, label: String, width: [String, Number], fixed: [String, Boolean] },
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
// el-tooltip 依赖 popper/teleport，替身仅透传默认插槽（内含 el-radio）
const ElTooltipStub = {
  name: 'ElTooltip',
  template: '<span class="el-tooltip-stub"><slot /></span>'
}

const jobInfo = {
  companyName: '某某科技',
  jobName: '前端工程师',
  positionName: '前端开发',
  bossName: '张三',
  bossTitle: 'HR'
}

// 两条历史记录，salaryDesc/postDescription 有差异，locationName 相同
const historyList = [
  {
    __ggr_updateTime: '2024-01-01T00:00:00.000Z',
    experienceName: '3-5年',
    degreeName: '本科',
    salaryDesc: '20-35k',
    postDescription: '负责前端开发',
    locationName: '上海',
    address: '张江'
  },
  {
    __ggr_updateTime: '2024-02-01T00:00:00.000Z',
    experienceName: '3-5年',
    degreeName: '本科',
    salaryDesc: '25-40k',
    postDescription: '负责前端与部分后端开发',
    locationName: '上海',
    address: '张江'
  }
]

function mountList(props: Record<string, unknown>) {
  return mount(JobInfoHistoryList, {
    props,
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: ElTableStub,
        ElTableColumn: ElTableColumnStub,
        ElTooltip: ElTooltipStub
      }
    }
  })
}

beforeEach(() => {
  vi.stubGlobal('electron', { ipcRenderer: { send: vi.fn() } })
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

describe('JobInfoHistoryList', () => {
  it('渲染顶部职位基础信息', () => {
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: historyList })
    const text = wrapper.text()
    expect(text).toContain('某某科技')
    expect(text).toContain('前端工程师')
    expect(text).toContain('前端开发')
    expect(text).toContain('张三')
    expect(text).toContain('HR')
  })

  it('为每条历史记录渲染一列（格式化后的更新时间表头）', () => {
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: historyList })
    // 表头含 YYYY-MM-DD HH:mm:ss 结构，且存在两个“作为diff基准”单选
    expect(wrapper.text()).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios.length).toBe(2)
  })

  it('渲染映射字段的行标题（薪资/职位描述/工作地点等）', () => {
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: historyList })
    const text = wrapper.text()
    for (const title of ['工作经验', '学历', '薪资', '职位描述', '工作地点', '地址']) {
      expect(text).toContain(title)
    }
  })

  it('diff 基准默认选中最后一条历史记录', () => {
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: historyList })
    const vm = wrapper.vm as unknown as { diffPivot: string }
    expect(vm.diffPivot).toBe(historyList[historyList.length - 1].__ggr_updateTime)
  })

  it('历史记录为空时 diff 基准为空字符串且不渲染基准单选', () => {
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: [] })
    const vm = wrapper.vm as unknown as { diffPivot: string }
    expect(vm.diffPivot).toBe('')
    expect(wrapper.findAll('input[type="radio"]')).toHaveLength(0)
  })

  it('渲染差异内容（薪资等变更通过 TextDiff 展示 ins/del）', () => {
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: historyList })
    // salaryDesc 由 20-35k 变为 25-40k，TextDiff 应产出 ins/del 标签
    const html = wrapper.html()
    expect(html).toContain('<ins')
    expect(html).toContain('<del')
  })

  it.each(['10000-15000元/月', '1000-1200元/周', '100-500元/时'])(
    '元制薪资历史仍以原文展示：%s',
    (salaryDesc) => {
      const typedList = [
        { ...historyList[0], salaryDesc },
        {
          ...historyList[1],
          __ggr_updateTime: '2024-03-01T00:00:00.000Z',
          salaryDesc
        }
      ]
      const wrapper = mountList({ jobInfo, jobInfoHistoryList: typedList })
      expect(wrapper.text()).toContain(salaryDesc)
    }
  )

  it('日薪历史仍以原文 diff，不被转成 K', () => {
    const dayList = [
      { ...historyList[0], salaryDesc: '1000-1200元/天' },
      { ...historyList[1], salaryDesc: '1000-1200元/天' }
    ]
    const wrapper = mountList({ jobInfo, jobInfoHistoryList: dayList })
    const text = wrapper.text()
    expect(text).toContain('1000-1200元/天')
    expect(text).not.toContain('1000-1200k')
  })
})
