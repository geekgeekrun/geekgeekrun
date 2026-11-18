import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import JobInfoSnapshot from './index.vue'

const baseJobInfo = {
  companyName: '某某科技',
  jobName: '前端工程师',
  positionName: '前端开发',
  experienceName: '3-5年',
  salaryLow: 20,
  salaryHigh: 35,
  salaryMonth: 14,
  description: '负责前端开发工作',
  bossName: '张三',
  bossTitle: 'HR'
}

function mountSnapshot(props: Record<string, unknown>) {
  return mount(JobInfoSnapshot, {
    props,
    global: {
      plugins: [ElementPlus]
    }
  })
}

describe('JobInfoSnapshot', () => {
  it('渲染公司、职位、分类等基础字段', () => {
    const wrapper = mountSnapshot({ jobInfo: baseJobInfo })
    const text = wrapper.text()
    expect(text).toContain('某某科技')
    expect(text).toContain('前端工程师')
    expect(text).toContain('前端开发')
    expect(text).toContain('3-5年')
    expect(text).toContain('负责前端开发工作')
  })

  it('薪资含月数时拼接“· N薪”', () => {
    const wrapper = mountSnapshot({ jobInfo: baseJobInfo })
    expect(wrapper.text()).toContain('20-35K·14薪')
  })

  it('薪资无月数时不拼接月薪', () => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, salaryMonth: 0 }
    })
    expect(wrapper.text()).toContain('20-35K')
    // 不应出现 “· N薪” 后缀
    expect(wrapper.text()).not.toMatch(/·\s*\d+薪/)
  })

  it('日薪按类型回显，不追加 k', () => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, salaryType: 4, salaryLow: 1000, salaryHigh: 1200, salaryMonth: null }
    })
    expect(wrapper.text()).toContain('1000-1200元/天')
  })

  it.each([
    [2, 10000, 15000, '10000-15000元/月'],
    [3, 1000, 1200, '1000-1200元/周'],
    [5, 100, 500, '100-500元/时']
  ])('类型 %s 按对应单位回显', (salaryType, salaryLow, salaryHigh, expected) => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, salaryType, salaryLow, salaryHigh, salaryMonth: null }
    })
    expect(wrapper.text()).toContain(expected)
  })

  it('无法解析的薪酬回退原文', () => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, salaryType: null, salaryLow: null, salaryHigh: null, salaryDesc: '面议' }
    })
    expect(wrapper.text()).toContain('面议')
  })

  it('BOSS 有 title 时拼接 “ - title”', () => {
    const wrapper = mountSnapshot({ jobInfo: baseJobInfo })
    expect(wrapper.text()).toContain('张三 - HR')
  })

  it('BOSS 无 title 时仅显示姓名', () => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, bossTitle: '' }
    })
    expect(wrapper.text()).toContain('张三')
    expect(wrapper.text()).not.toContain(' - ')
  })

  it('scene=startChatRecord 且有日期时显示格式化的开聊时间', () => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, date: '2024-01-02T03:04:05.000Z' },
      scene: 'startChatRecord'
    })
    const text = wrapper.text()
    expect(text).toContain('开聊时间')
    expect(text).not.toContain('标记时间')
    // 具体本地时区格式不作强断言，仅校验有 YYYY-MM-DD HH:mm:ss 结构
    expect(text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
  })

  it('scene=markAsNotSuitRecord 且无日期时显示“无记录”', () => {
    const wrapper = mountSnapshot({
      jobInfo: { ...baseJobInfo, date: null },
      scene: 'markAsNotSuitRecord'
    })
    const text = wrapper.text()
    expect(text).toContain('标记时间')
    expect(text).toContain('无记录')
    expect(text).not.toContain('开聊时间')
  })

  it('未指定 scene 时不显示开聊/标记时间行', () => {
    const wrapper = mountSnapshot({ jobInfo: baseJobInfo })
    const text = wrapper.text()
    expect(text).not.toContain('开聊时间')
    expect(text).not.toContain('标记时间')
  })
})
