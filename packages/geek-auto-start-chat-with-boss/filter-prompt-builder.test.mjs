import { describe, expect, it } from 'vitest'
import {
  EMPTY_PROMPT_DRAFT,
  buildPromptDraftFromRegexForm,
  buildPromptDraftFromWizard,
  buildPromptPolishMessages,
  normalizeRegexFormToPromptConditions,
  renderPromptFromConditions
} from './filter-prompt-builder.mjs'

const regexForm = {
  enableCompanyAllowList: true,
  expectCompanies: ['字节跳动', '美团'],
  expectCityList: ['北京', '上海'],
  expectSalaryLow: 20,
  expectSalaryHigh: 35,
  expectSalaryCalculateWay: 1,
  expectWorkExpList: ['3-5年'],
  expectDegreeList: ['本科'],
  expectJobNameRegExpStr: '前端|FE',
  expectJobTypeRegExpStr: '开发',
  expectJobDescRegExpStr: 'Vue',
  jobDetailRegExpMatchLogic: 2,
  blockCompanyNameRegExpStr: '外包',
  markAsNotActiveSelectedTimeRange: 5,
  jobNotMatchStrategy: 1
}

describe('filter-prompt-builder', () => {
  it('把当前正则表单转成包含全部条件的 Prompt 草稿', () => {
    const prompt = buildPromptDraftFromRegexForm(regexForm)
    expect(prompt).toContain('北京、上海')
    expect(prompt).toContain('月薪 20K-35K')
    expect(prompt).toContain('3-5年')
    expect(prompt).toContain('本科')
    expect(prompt).toContain('字节跳动、美团')
    expect(prompt).toContain('外包')
    expect(prompt).toContain('/前端|FE/')
    expect(prompt).toContain('/Vue/')
    expect(prompt).toContain('任一匹配')
    expect(prompt).toContain('在 BOSS 上标记不合适')
  })

  it('空条件返回明确的空态提示，不伪造条件', () => {
    expect(buildPromptDraftFromRegexForm({})).toBe(EMPTY_PROMPT_DRAFT)
    expect(renderPromptFromConditions({})).toBe(EMPTY_PROMPT_DRAFT)
  })

  it('缺失字段不抛错，只渲染存在的条件', () => {
    const prompt = buildPromptDraftFromRegexForm({
      expectCityList: ['深圳'],
      expectSalaryLow: '30'
    })
    expect(prompt).toContain('深圳')
    expect(prompt).toContain('月薪 30K 以上')
    expect(prompt).not.toContain('工作经验')
    expect(prompt).not.toContain('学历要求')
  })

  it('同一份表单输出稳定，便于 UI 预览和测试', () => {
    expect(buildPromptDraftFromRegexForm(regexForm)).toBe(
      buildPromptDraftFromRegexForm({ ...regexForm, expectCityList: ['北京', '上海', '北京'] })
    )
  })

  it('向导条件走同一个渲染器，并支持不同字段名', () => {
    const prompt = buildPromptDraftFromWizard({
      cities: ['杭州'],
      salaryLow: 15,
      salaryHigh: 25,
      salaryCalculateWay: 2,
      workExp: ['1-3年'],
      degrees: ['大专'],
      companies: ['示例公司'],
      blockCompanies: ['驻场'],
      jobNameRegExp: 'Java',
      activeRange: 3,
      markNotSuitStrategy: 2
    })
    expect(prompt).toContain('杭州')
    expect(prompt).toContain('年包 15K-25K')
    expect(prompt).toContain('1-3年')
    expect(prompt).toContain('大专')
    expect(prompt).toContain('示例公司')
    expect(prompt).toContain('驻场')
    expect(prompt).toContain('/Java/')
    expect(prompt).toContain('在本地标记不合适')
  })

  it('正则表单的结构化条件保留匹配逻辑与空数组', () => {
    const conditions = normalizeRegexFormToPromptConditions({
      expectCityList: [],
      jobDetailRegExpMatchLogic: 1
    })
    expect(conditions.cities).toEqual([])
    expect(conditions.matchLogic).toBe(1)
    expect(conditions.regexLines).toEqual([])
  })

  it('LLM 润色消息明确禁止增删条件', () => {
    const messages = buildPromptPolishMessages({ draft: '只看北京', conditions: { cities: ['北京'] } })
    expect(messages).toHaveLength(2)
    expect(messages[0].content).toContain('严禁增删')
    expect(messages[1].content).toContain('只看北京')
    expect(messages[1].content).toContain('北京')
  })
})
