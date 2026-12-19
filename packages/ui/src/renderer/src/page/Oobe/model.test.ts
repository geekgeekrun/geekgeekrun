import { describe, expect, it } from 'vitest'
import {
  CombineRecommendJobFilterType,
  SalaryCalculateWay
} from '@geekgeekrun/sqlite-plugin/src/enums'
import { buildPromptDraftFromRegexForm } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-prompt-builder.mjs'
import {
  OOBE_STEPS,
  buildOobeExplanationConfig,
  buildOobeFilterPayload,
  buildOobePromptForm,
  buildOobeSearchConditionsSnapshot,
  changeSalaryCalculateWay,
  countConfiguredLlmConfigs,
  createOobeState,
  formatMonthlySalaryYuan,
  getFilterSubIndex,
  getNotSuitRows,
  getSalaryMax,
  getScreens,
  isLlmFormValid,
  normalizeInitialLlmConfig,
  setLlmIntent,
  setMatchType,
  setSearchIntent,
  syncStaticConditionsFromCities,
  type OobeInitialState
} from './model'

function initial(overrides: Partial<OobeInitialState> = {}): OobeInitialState {
  return {
    cookieValid: false,
    lastBrowser: null,
    llmConfigList: [],
    llmConfigured: false,
    agreementAccepted: false,
    oobeCompleted: false,
    ...overrides
  }
}

describe('createOobeState', () => {
  it('求职期望、不合适处理与确认页从空白开始', () => {
    const state = createOobeState(initial())
    expect(state.cities).toEqual([])
    expect(state.workExpList).toEqual([])
    expect(state.salaryTypeList).toEqual([])
    expect(state.salaryCalculateWay).toBe(SalaryCalculateWay.MONTH_SALARY)
    expect(state.salaryRanges).toEqual({
      1: { low: null },
      2: { low: null },
      3: { low: null },
      4: { low: null },
      5: { low: null }
    })
    expect(state.jobTypeNames).toEqual([])
    expect(state.jobTypeRegExp).toBe('')
    expect(state.jobTypeWasConfigured).toBe(false)
    expect(state.extraJobFilterPresent).toBe(false)
    expect(state.matchType).toBe('regex')
    expect(state.llmPrompt).toBe('')
    expect(state.llmPromptEdited).toBe(false)
    expect(state.llmIntent).toBeNull()
    expect(state.notSuit.expectCityNotMatchStrategy).toBe(3)
    expect(state.notSuit.jobNotMatchStrategy).toBe(1)
    expect(state.searchIntent).toBeNull()
    expect(state.searchView).toBe('question')
    expect(state.jobSourceList.map((it) => it.type)).toEqual(['expect', 'recommend', 'search'])
    expect(state.jobSourceList.find((it) => it.type === 'expect')?.enabled).toBe(true)
    expect(state.jobSourceList.find((it) => it.type === 'search')?.enabled).toBe(false)
  })

  it('空模板不计入大模型数量；只有一个配置时直接回填表单', () => {
    const onlyBlank = createOobeState(
      initial({
        llmConfigList: [{ providerCompleteApiUrl: '', model: '', providerApiSecret: '' }]
      })
    )
    expect(onlyBlank.llmConfigCount).toBe(0)
    expect(onlyBlank.llmConfigChoiceRequired).toBe(false)
    expect(onlyBlank.llmConfigView).toBe('form')

    const oneConfigured = createOobeState(
      initial({
        llmConfigured: true,
        llmConfigList: [
          { providerCompleteApiUrl: '', model: '' },
          { providerCompleteApiUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }
        ]
      })
    )
    expect(oneConfigured.llmConfigCount).toBe(1)
    expect(oneConfigured.llmConfigChoiceRequired).toBe(false)
    expect(oneConfigured.llmConfigView).toBe('form')
    // 优先回填真正配置过的那一条，而不是第一份空模板
    expect(oneConfigured.llmConfig.providerCompleteApiUrl).toBe('https://api.deepseek.com/v1')
  })

  it('多个已配置模型时要求先选择配置窗口或重置', () => {
    const list = [
      { providerCompleteApiUrl: 'https://a.example/v1', model: 'model-a' },
      { providerCompleteApiUrl: 'https://b.example/v1', model: 'model-b' }
    ]
    const state = createOobeState(initial({ llmConfigured: true, llmConfigList: list }))
    expect(countConfiguredLlmConfigs(list)).toBe(2)
    expect(state.llmConfigCount).toBe(2)
    expect(state.llmConfigChoiceRequired).toBe(true)
    expect(state.llmConfigView).toBe('choice')
    const screen = getScreens(state).find((it) => it.key === 'llmConfig')
    expect(screen?.title).toBe('配置大模型')
    expect(screen?.subtitle).toContain('多个大模型')
    expect(normalizeInitialLlmConfig(list).model).toBe('model-a')

    // 选择重置后进入表单视图，但「存在多份配置」的事实保留，后退才能回到选择页
    state.llmConfigView = 'form'
    state.llmResetChosen = true
    const resetScreen = getScreens(state).find((it) => it.key === 'llmConfig')
    expect(resetScreen?.subtitle).toContain('已重置')
  })
})

describe('步骤与屏幕', () => {
  it('选择使用大模型时包含配置步骤，选择不使用时跳过', () => {
    const state = createOobeState(initial())
    setLlmIntent(state, 'yes')
    expect(getScreens(state).some((it) => it.key === 'llmConfig')).toBe(true)
    setLlmIntent(state, 'no')
    expect(getScreens(state).some((it) => it.key === 'llmConfig')).toBe(false)
    expect(getScreens(state).map((it) => it.key)).toContain('filters.cityExp')
    expect(getScreens(state).at(-1)?.key).toBe('done')
  })

  it('匹配方式是独立步骤，位于不合适处理之后、确认设置之前', () => {
    const state = createOobeState(initial())
    const screenKeys = getScreens(state).map((it) => it.key)
    expect(screenKeys.indexOf('matchMode')).toBe(screenKeys.indexOf('notSuit') + 1)
    expect(screenKeys.indexOf('review')).toBe(screenKeys.indexOf('matchMode') + 1)
    expect(screenKeys).not.toContain('filters.matchMode')

    const stepKeys = OOBE_STEPS.map((it) => it.key)
    expect(stepKeys.indexOf('matchMode')).toBe(stepKeys.indexOf('notSuit') + 1)
    expect(stepKeys.indexOf('review')).toBe(stepKeys.indexOf('matchMode') + 1)
    // 求职期望只剩工作地+经验、薪资、职位类型三个子屏
    expect(getFilterSubIndex('filters.jobType')).toBe(2)
    expect(getFilterSubIndex('matchMode')).toBe(-1)
  })

  it('搜索条件步骤位于确认设置之后、完成之前', () => {
    const state = createOobeState(initial())
    const list = getScreens(state)
    const reviewIndex = list.findIndex((it) => it.key === 'review')
    const searchIndex = list.findIndex((it) => it.key === 'search')
    const doneIndex = list.findIndex((it) => it.key === 'done')
    expect(searchIndex).toBe(reviewIndex + 1)
    expect(doneIndex).toBe(searchIndex + 1)
    expect(list.at(-1)?.key).toBe('done')
  })

  it('打开向导时已同意协议则不再生成协议屏，且会话内同意不会让屏幕消失', () => {
    const skipped = createOobeState(initial({ agreementAccepted: true }))
    expect(skipped.skipAgreement).toBe(true)
    expect(getScreens(skipped).some((it) => it.key === 'agreement')).toBe(false)
    // 欢迎页之后直接进入浏览器步骤
    expect(getScreens(skipped)[1]?.key).toBe('browser')

    const fresh = createOobeState(initial())
    expect(fresh.skipAgreement).toBe(false)
    expect(getScreens(fresh).some((it) => it.key === 'agreement')).toBe(true)
    // 本次向导里点了「同意」只是写 agreementAccepted，协议屏仍留在本次流程里
    fresh.agreementAccepted = true
    expect(fresh.skipAgreement).toBe(false)
    expect(getScreens(fresh).some((it) => it.key === 'agreement')).toBe(true)
  })

  it('切换到大模型会重置 AI 匹配；未配置时不能选择 AI', () => {
    const state = createOobeState(initial())
    setLlmIntent(state, 'yes')
    setMatchType(state, 'ai')
    expect(state.matchType).toBe('regex')

    state.llmConfigured = true
    setMatchType(state, 'ai')
    expect(state.matchType).toBe('ai')
    setLlmIntent(state, 'no')
    expect(state.matchType).toBe('regex')
  })
})

describe('薪资', () => {
  it('月薪 K 与年包 W 按 12 个月换算', () => {
    const state = createOobeState(initial())
    state.salaryRanges[1] = { low: 20 }
    changeSalaryCalculateWay(state, SalaryCalculateWay.ANNUAL_PACKAGE)
    expect(state.salaryRanges[1]).toEqual({ low: 24 })
    changeSalaryCalculateWay(state, SalaryCalculateWay.MONTH_SALARY)
    expect(state.salaryRanges[1]).toEqual({ low: 20 })
  })

  it('只采集最低薪资，保存时上限始终为空', () => {
    const state = createOobeState(initial())
    state.salaryTypeList = [1]
    state.salaryRanges[1] = { low: 20 }
    const payload = buildOobeFilterPayload(state)
    expect(payload.expectSalaryLow).toBe(20)
    expect(payload.expectSalaryHigh).toBeNull()
  })

  it('保存时清空未勾选计薪方式的范围', () => {
    const state = createOobeState(initial())
    state.salaryTypeList = [2]
    state.salaryRanges[1] = { low: 20 }
    state.salaryRanges[2] = { low: 5000 }
    const payload = buildOobeFilterPayload(state)
    expect(payload.expectSalaryTypeList).toEqual([2])
    expect(payload.expectSalaryLow).toBeNull()
    expect(payload.expectSalaryHigh).toBeNull()
    expect(payload.expectSalaryMonthYuanLow).toBe(5000)
    expect(payload.expectSalaryMonthYuanHigh).toBeNull()
  })

  it('向导内全职工作的月薪 K 与年包上限均为 10000', () => {
    expect(getSalaryMax(1, SalaryCalculateWay.MONTH_SALARY)).toBe(10000)
    expect(getSalaryMax(1, SalaryCalculateWay.ANNUAL_PACKAGE)).toBe(10000)
  })

  it('月薪 K 按输入框展示的整数换算成元并使用千分位', () => {
    expect(formatMonthlySalaryYuan(20)).toBe('20,000')
    // 年包换算可能产生小数，输入框 precision=0 显示 167，备注也按 167 计算
    expect(formatMonthlySalaryYuan(166.67)).toBe('167,000')
    expect(formatMonthlySalaryYuan(1.5)).toBe('2,000')
    expect(formatMonthlySalaryYuan(1234)).toBe('1,234,000')
    expect(formatMonthlySalaryYuan(0.4)).toBe('')
    expect(formatMonthlySalaryYuan(0)).toBe('')
    expect(formatMonthlySalaryYuan(null)).toBe('')
    expect(formatMonthlySalaryYuan(undefined)).toBe('')
  })
})

describe('AI Prompt 与 AI 复核', () => {
  it('Prompt 包含向导隐含的活跃度默认值与默认标记策略', () => {
    const state = createOobeState(initial())
    state.cities = ['杭州']
    const form = buildOobePromptForm(state)
    expect(form.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(form.jobNotActiveStrategy).toBe(1)

    const prompt = buildPromptDraftFromRegexForm(form)
    expect(prompt).toContain('BOSS 最近活跃时间属于')
    expect(prompt).toContain('BOSS 活跃度不符合时：在 BOSS 上标记不合适')
  })

  it('AI 复核包含向导隐含的活跃度与全部不合适策略', () => {
    const state = createOobeState(initial())
    state.cities = ['杭州']
    state.notSuit.expectCityNotMatchStrategy = 1
    state.notSuit.strategyScopeOptionWhenMarkJobCityNotMatch = 1
    state.notSuit.jobNotActiveStrategy = 2
    // StepNotSuit 会往同一对象挂条件字段；不能把这里的 0 带到复核配置里
    state.notSuit.markAsNotActiveSelectedTimeRange = 0
    state.notSuit.expectJobNameRegExpStr = ''

    const config = buildOobeExplanationConfig(state)
    expect(config.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(config.expectCityList).toEqual(['杭州'])
    expect(config.expectCityNotMatchStrategy).toBe(1)
    expect(config.strategyScopeOptionWhenMarkJobCityNotMatch).toBe(1)
    expect(config.jobNotActiveStrategy).toBe(2)
    expect(config.jobNotMatchStrategy).toBe(1)
    expect(config.expectSalaryNotMatchStrategy).toBe(3)
    expect(config.blockCompanyNameRegMatchStrategy).toBe(3)
  })
})

describe('保存载荷', () => {
  it('只提交向导管理的字段', () => {
    const state = createOobeState(initial())
    state.cities = ['杭州']
    state.workExpList = ['1-3年']
    state.salaryTypeList = [1]
    state.salaryRanges[1] = { low: 20 }
    state.jobTypeRegExp = '^(前端)$'
    state.notSuit.expectCityNotMatchStrategy = 1
    const payload = buildOobeFilterPayload(state)
    expect(payload.expectCityList).toEqual(['杭州'])
    expect(payload.expectWorkExpList).toEqual(['1-3年'])
    expect(payload.expectSalaryTypeList).toEqual([1])
    expect(payload.expectSalaryLow).toBe(20)
    expect(payload.expectSalaryHigh).toBeNull()
    expect(payload.expectJobTypeRegExpStr).toBe('^(前端)$')
    expect(payload.expectCityNotMatchStrategy).toBe(1)
    expect(payload.jobNotMatchStrategy).toBe(1)
    expect(Object.hasOwn(payload, 'expectCompanies')).toBe(false)
    expect(Object.hasOwn(payload, 'jobNotActiveStrategy')).toBe(false)
    expect(Object.hasOwn(payload, 'expectJobNameRegExpStr')).toBe(false)
  })

  it('AI 模式只在有 Prompt 时写入 jobFilterLlmPrompt', () => {
    const state = createOobeState(initial({ llmConfigured: true }))
    state.llmConfigured = true
    setMatchType(state, 'ai')
    expect(Object.hasOwn(buildOobeFilterPayload(state), 'jobFilterLlmPrompt')).toBe(false)
    state.llmPrompt = '只要前端'
    expect(buildOobeFilterPayload(state).jobFilterLlmPrompt).toBe('只要前端')
    expect(buildOobeFilterPayload(state).jobFilterMatchType).toBe('ai')
  })

  it('进入列表页时按已选城市生成固定组合条件，每城一条且仅城市有值', () => {
    const state = createOobeState(initial())
    state.cities = ['杭州', '北京']
    syncStaticConditionsFromCities(state)
    expect(state.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: '杭州',
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: '北京',
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])

    // 未编辑时，返回并改了城市再进入会按新城市重新生成
    state.cities = ['上海']
    syncStaticConditionsFromCities(state)
    expect(state.staticCombineRecommendJobFilterConditions).toHaveLength(1)
    expect(state.staticCombineRecommendJobFilterConditions[0].city).toBe('上海')

    // 用户手动编辑后不再覆盖
    state.staticCombineRecommendJobFilterConditions[0].salary = 5
    state.cities = ['深圳']
    syncStaticConditionsFromCities(state)
    expect(state.staticCombineRecommendJobFilterConditions).toHaveLength(1)
    expect(state.staticCombineRecommendJobFilterConditions[0]).toMatchObject({
      city: '上海',
      salary: 5
    })
  })

  it('选择设置搜索条件时写入固定组合遍历方式与静态条件', () => {
    const state = createOobeState(initial())
    state.cities = ['杭州']
    syncStaticConditionsFromCities(state)
    setSearchIntent(state, 'yes')
    const payload = buildOobeFilterPayload(state)
    expect(payload.combineRecommendJobFilterType).toBe(CombineRecommendJobFilterType.STATIC_COMBINE)
    expect(payload.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: '杭州',
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])
  })

  it('只有选择设置搜索条件时才写入职位来源列表', () => {
    const state = createOobeState(initial())
    // 未回答 / 回答「否」：不携带 jobSourceList / 固定组合字段，整体覆盖回落模板默认值
    expect(Object.hasOwn(buildOobeFilterPayload(state), 'jobSourceList')).toBe(false)
    expect(Object.hasOwn(buildOobeFilterPayload(state), 'combineRecommendJobFilterType')).toBe(
      false
    )
    expect(
      Object.hasOwn(buildOobeFilterPayload(state), 'staticCombineRecommendJobFilterConditions')
    ).toBe(false)
    setSearchIntent(state, 'no')
    expect(Object.hasOwn(buildOobeFilterPayload(state), 'jobSourceList')).toBe(false)
    expect(Object.hasOwn(buildOobeFilterPayload(state), 'combineRecommendJobFilterType')).toBe(
      false
    )

    // 回答「是」：写入表单转配置后的职位来源列表（去掉 label，保留关键词）
    setSearchIntent(state, 'yes')
    const search = state.jobSourceList.find((it) => it.type === 'search')!
    search.enabled = true
    search.children = [{ type: 'search-kw', enabled: true, keyword: '前端' }]
    const payload = buildOobeFilterPayload(state)
    const jobSourceList = payload.jobSourceList as Array<Record<string, unknown>>
    expect(jobSourceList.map((it) => it.type)).toEqual(['expect', 'recommend', 'search'])
    expect(jobSourceList[0].label).toBeUndefined()
    expect(jobSourceList[2].children).toEqual([
      { type: 'search-kw', enabled: true, keyword: '前端' }
    ])
  })

  it('buildOobeSearchConditionsSnapshot：回答否取默认快照，回答是取表单搜索条件', () => {
    const state = createOobeState(initial())

    // 未回答 / 回答否：模板默认搜索条件
    const defaultSnapshot = buildOobeSearchConditionsSnapshot(state)
    expect(defaultSnapshot.combineRecommendJobFilterType).toBe(
      CombineRecommendJobFilterType.STATIC_COMBINE
    )
    expect(defaultSnapshot.staticCombineRecommendJobFilterConditions).toEqual([])
    const defaultExpect = defaultSnapshot.jobSourceList.find((it) => it.type === 'expect')
    expect(defaultExpect?.enabled).toBe(true)
    expect(defaultSnapshot.jobSourceList.find((it) => it.type === 'search')?.enabled).toBe(false)

    // 回答是：职位来源与固定组合条件来自当前表单
    setSearchIntent(state, 'yes')
    const search = state.jobSourceList.find((it) => it.type === 'search')!
    search.enabled = true
    search.children = [{ type: 'search-kw', enabled: true, keyword: '前端' }]
    state.staticCombineRecommendJobFilterConditions = [
      {
        city: '杭州',
        salary: 406,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ]
    const finalSnapshot = buildOobeSearchConditionsSnapshot(state)
    expect(finalSnapshot.combineRecommendJobFilterType).toBe(
      CombineRecommendJobFilterType.STATIC_COMBINE
    )
    expect(finalSnapshot.jobSourceList.find((it) => it.type === 'search')).toEqual({
      type: 'search',
      enabled: true,
      children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
    })
    expect(finalSnapshot.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: '杭州',
        salary: 406,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])

    setSearchIntent(state, 'no')
    expect(buildOobeSearchConditionsSnapshot(state)).toEqual(defaultSnapshot)
  })
})

describe('不合适处理', () => {
  it('条件未设置时对应行不可编辑', () => {
    const state = createOobeState(initial())
    const rows = getNotSuitRows(state)
    expect(rows.map((it) => it.label)).toEqual(['城市', '工作经验', '薪资', '职位类型'])
    expect(rows.find((it) => it.key === 'city')?.conditionSet).toBe(false)
    expect(rows.find((it) => it.key === 'workExp')?.conditionSet).toBe(false)
    expect(rows.find((it) => it.key === 'jobDetail')?.conditionSet).toBe(false)
    // 未选择计薪方式时薪资条件视为“未设置筛选”，该行可设置处理方式
    expect(rows.find((it) => it.key === 'salary')?.conditionSet).toBe(true)
  })

  it('设置条件后对应行可编辑', () => {
    const state = createOobeState(initial())
    state.cities = ['杭州']
    state.workExpList = ['1-3年']
    state.jobTypeRegExp = '^(前端)$'
    expect(getNotSuitRows(state).every((it) => it.conditionSet)).toBe(true)
  })
})

describe('大模型表单', () => {
  it('要求合法 http(s) URL 与非空模型', () => {
    const state = createOobeState(initial())
    expect(isLlmFormValid(state.llmConfig)).toBe(false)
    state.llmConfig.providerCompleteApiUrl = 'https://api.deepseek.com/v1'
    expect(isLlmFormValid(state.llmConfig)).toBe(false)
    state.llmConfig.model = 'deepseek-chat'
    expect(isLlmFormValid(state.llmConfig)).toBe(false)
    state.llmConfig.providerApiSecret = 'sk-test'
    expect(isLlmFormValid(state.llmConfig)).toBe(true)
    state.llmConfig.providerCompleteApiUrl = 'file:///etc/passwd'
    expect(isLlmFormValid(state.llmConfig)).toBe(false)
  })
})
