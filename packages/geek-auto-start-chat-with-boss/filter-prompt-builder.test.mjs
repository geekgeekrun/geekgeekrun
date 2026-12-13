import { describe, expect, it } from 'vitest'
import { buildJobTypeRegExpFromNames } from './boss-position-types.mjs'
import {
  DEFAULT_POLISH_MAX_TOKENS,
  EMPTY_PROMPT_DRAFT,
  PROMPT_PREMISE,
  WIZARD_EMPTY_PROMPT_DRAFT,
  buildPromptDraftFromRegexForm,
  buildPromptDraftFromWizard,
  buildPromptPolishMessages,
  ensurePromptPremise,
  formatActiveRangeText,
  formatSalaryText,
  formatSalaryTypesText,
  formatWorkExpYearsText,
  normalizeRegexFormToPromptConditions,
  normalizeWizardToPromptConditions,
  pickPolishMaxTokens,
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
  it('所有 Prompt 都以“请用中文回应。”开头', () => {
    expect(PROMPT_PREMISE).toBe('请用中文回应。')
    for (const prompt of [
      renderPromptFromConditions({ cities: ['北京'] }),
      buildPromptDraftFromRegexForm({ expectCityList: ['北京'] }),
      buildPromptDraftFromWizard({ cities: ['北京'] }),
      buildPromptDraftFromWizard({})
    ]) {
      expect(prompt.startsWith(`${PROMPT_PREMISE}\n`)).toBe(true)
    }
  })

  it('ensurePromptPremise 兜底润色结果', () => {
    expect(ensurePromptPremise('只看北京的前端')).toBe(`${PROMPT_PREMISE}\n只看北京的前端`)
    expect(ensurePromptPremise(`${PROMPT_PREMISE}\n只看北京的前端`)).toBe(
      `${PROMPT_PREMISE}\n只看北京的前端`
    )
    // 模型换个说法也算保留
    expect(ensurePromptPremise('请用中文回答。\n只看北京')).toBe('请用中文回答。\n只看北京')
    expect(ensurePromptPremise(undefined)).toBe('')
    expect(ensurePromptPremise('   ')).toBe('')
  })

  it('把当前正则表单转成包含全部条件的 Prompt 草稿', () => {
    const prompt = buildPromptDraftFromRegexForm(regexForm)
    expect(prompt.startsWith(`${PROMPT_PREMISE}\n`)).toBe(true)
    expect(prompt).toContain('北京、上海')
    expect(prompt).toContain('月薪 20K-35K')
    expect(prompt).toContain('3-5年')
    expect(prompt).toContain('本科')
    expect(prompt).toContain('字节跳动、美团')
    expect(prompt).toContain('外包')
    expect(prompt).toContain('职位名称包含「前端、FE」')
    expect(prompt).not.toContain('/前端|FE/')
    expect(prompt).toContain('职位描述需提到「Vue」')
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
    expect(prompt).toContain('月薪 30K以上')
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
    expect(prompt).toContain('年包 15万-25万') // 年包的单位是万元，不是 K
    expect(prompt).not.toContain('15K')
    expect(prompt).toContain('1-3年')
    expect(prompt).toContain('大专')
    expect(prompt).toContain('示例公司')
    expect(prompt).toContain('驻场')
    expect(prompt).toContain('职位名称包含「Java」')
    expect(prompt).toContain('在本地标记不合适')
  })

  it('向导新字段：经验年限、期望公司描述、职位关键词都进入 Prompt', () => {
    const prompt = buildPromptDraftFromWizard({
      cities: ['北京', '上海'],
      salaryLow: 30,
      salaryHigh: 50,
      salaryCalculateWay: 2,
      workExpYears: { min: 3, max: 5 },
      companyDescription: '世界500强；不要外包',
      keywords: ['前端', 'Vue'],
      activeRange: 7,
      markNotSuitStrategy: 1
    })
    expect(prompt).toContain('北京、上海')
    expect(prompt).toContain('年包 30万-50万')
    expect(prompt).toContain('岗位要求的经验为 3-5 年')
    expect(prompt).toContain('期望的公司：世界500强；不要外包')
    expect(prompt).toContain('不一定是精确的公司名') // 提醒模型这是描述，不是公司名
    expect(prompt).toContain('职位关键词：前端、Vue')
    expect(prompt).toContain('在 BOSS 上标记不合适')
  })

  it('关键词句说明按职业方向理解，不按相同字扩展', () => {
    const prompt = buildPromptDraftFromWizard({ keywords: ['HR', '招聘运营'] })
    expect(prompt).toContain('职位关键词：HR、招聘运营')
    expect(prompt).toContain('这些是职业方向，不是字面词')
    expect(prompt).toContain('不要因为名称里含有相同的字就扩展到别的方向')
  })

  it('公司描述的换行折叠成「；」，不破坏 Prompt 的编号列表', () => {
    const prompt = buildPromptDraftFromWizard({
      cities: ['北京'],
      companyDescription: '世界500强\n不要外包\n\n不要劳务派遣'
    })
    expect(prompt).toContain('期望的公司：世界500强；不要外包；不要劳务派遣')
    expect(prompt).not.toContain('；；')
    // 描述只占一行，后面的收尾句仍是一条完整列表项
    const lines = prompt.split('\n')
    const descriptionLine = lines.find((it) => it.includes('期望的公司：'))
    expect(descriptionLine).toBeTruthy()
    expect(descriptionLine).toContain('拿不准的不要猜测')
  })

  it('按条件分类写入不合适处理，并带上标注范围', () => {
    const prompt = buildPromptDraftFromWizard({
      cities: ['杭州'],
      salaryLow: 20,
      keywords: ['前端'],
      activeRange: 7,
      notSuit: {
        expectCityNotMatchStrategy: 1,
        strategyScopeOptionWhenMarkJobCityNotMatch: 1,
        expectSalaryNotMatchStrategy: 3,
        jobNotMatchStrategy: 2,
        jobNotActiveStrategy: 1
      }
    })
    expect(prompt).toContain('工作地不符合时：在 BOSS 上标记不合适（所有职位）。')
    expect(prompt).toContain('薪资不符合时：仅本次运行跳过，不标记。')
    expect(prompt).toContain('职位名称/类型/描述不符合时：在本地标记不合适。')
    expect(prompt).toContain('BOSS 活跃度不符合时：在 BOSS 上标记不合适。')
    expect(prompt).not.toContain('工作经验不符合时')
    expect(prompt).not.toContain('公司名命中屏蔽正则不符合时')
  })

  it('正则表单的处理方式取当前配置', () => {
    const prompt = buildPromptDraftFromRegexForm({
      expectCityList: ['北京'],
      expectCityNotMatchStrategy: 2,
      strategyScopeOptionWhenMarkJobCityNotMatch: 2
    })
    expect(prompt).toContain('工作地不符合时：在本地标记不合适（仅期望公司匹配的职位）。')
  })

  it('向导不再带学历：不填就不出现学历行', () => {
    const prompt = buildPromptDraftFromWizard({ cities: ['北京'] })
    expect(prompt).not.toContain('学历')
  })

  it('空态：向导用固定“看到就投递”，正则表单保留引导文案', () => {
    expect(EMPTY_PROMPT_DRAFT).not.toContain('学历')
    expect(WIZARD_EMPTY_PROMPT_DRAFT).toBe(`${PROMPT_PREMISE}\n不筛选任何职位，看到就投递`)
    expect(buildPromptDraftFromRegexForm({})).toBe(EMPTY_PROMPT_DRAFT)
    expect(buildPromptDraftFromWizard({})).toBe(WIZARD_EMPTY_PROMPT_DRAFT)
    // 只填了 0 / 空数组也视为没有条件
    expect(buildPromptDraftFromWizard({ cities: [], activeRange: 0 })).toBe(
      WIZARD_EMPTY_PROMPT_DRAFT
    )
  })

  describe('薪资单位', () => {
    it.each([
      [20, 35, 1, '月薪 20K-35K'],
      [30, 50, 2, '年包 30万-50万'],
      [30, '', 2, '年包 30万以上'],
      ['', 25, 1, '月薪 25K以下'],
      [20.5, '', 1, '月薪 20.5K以上']
    ])('%s ~ %s（方式 %s）→ %s', (low, high, way, expected) => {
      expect(formatSalaryText(low, high, way)).toBe(expected)
    })

    it('两侧都空返回空串；方式缺省按月薪', () => {
      expect(formatSalaryText('', '', 1)).toBe('')
      expect(formatSalaryText(10, '', undefined)).toBe('月薪 10K以上')
    })

    it('正则表单路径同样按方式带单位', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectSalaryLow: 30,
        expectSalaryCalculateWay: 2
      })
      expect(prompt).toContain('年包 30万以上')
    })
  })

  describe('向导经验类型', () => {
    it('实习 / 应届写成 BOSS 的工作经验原文案', () => {
      expect(buildPromptDraftFromWizard({ workExpKind: 'intern' })).toContain(
        '岗位要求的经验为 在校生（实习岗位）'
      )
      expect(buildPromptDraftFromWizard({ workExpKind: 'fresh' })).toContain(
        '岗位要求的经验为 应届生'
      )
    })

    it('经验不限写成对应条件', () => {
      expect(buildPromptDraftFromWizard({ workExpKind: 'any' })).toContain(
        '岗位要求的经验为 经验不限'
      )
    })

    it('不筛选不产生经验条件', () => {
      expect(buildPromptDraftFromWizard({ workExpKind: 'none' })).toBe(WIZARD_EMPTY_PROMPT_DRAFT)
    })

    it('输入年限仍按上下限描述', () => {
      expect(
        buildPromptDraftFromWizard({
          workExpKind: 'custom',
          workExpYears: { min: 10, max: null }
        })
      ).toContain('岗位要求的经验为 10 年以上')
    })
  })

  describe('工作经验年限', () => {
    it.each([
      [3, 5, '3-5 年'],
      [5, '', '5 年以上'],
      ['', 2, '2 年以内'],
      [0, 1, '1 年以内'],
      [3, 3, '3 年'],
      [5, 3, '3-5 年'], // 上下限写反自动互换
      [0, 0, '无经验要求（应届生 / 经验不限）'],
      [0, '', ''],
      ['', '', ''],
      [-1, '', '']
    ])('%s ~ %s → %s', (min, max, expected) => {
      expect(formatWorkExpYearsText(min, max)).toBe(expected)
    })
  })

  describe('活跃度用 BOSS 原文案，不用“第 N 档”', () => {
    it('把拉杆值翻译成「视为不活跃的范围」和「至少要多活跃」', () => {
      expect(formatActiveRangeText(1)).toBe(
        'BOSS 最近活跃时间属于「半年前活跃」的视为不活跃，应跳过；至少「近半年活跃」才算活跃'
      )
      expect(formatActiveRangeText(7)).toBe(
        'BOSS 最近活跃时间属于「半年前活跃～本月活跃」的视为不活跃，应跳过；至少「2周内活跃」才算活跃'
      )
      expect(formatActiveRangeText(10)).toContain('至少「昨日活跃」才算活跃')
    })

    it('0 / 非法值 = 不筛选', () => {
      for (const value of [0, -1, 99, undefined, null, '', 'abc']) {
        expect(formatActiveRangeText(value)).toBe('')
      }
    })

    it('不出现“档”', () => {
      for (let i = 1; i <= 13; i += 1) expect(formatActiveRangeText(i)).not.toContain('档')
    })

    it('进入 Prompt', () => {
      expect(buildPromptDraftFromWizard({ activeRange: 8 })).toContain('「半年前活跃～2周内活跃」')
    })
  })

  describe('正则改写成意图描述', () => {
    it('枚举职位类型只写所选名称，不概括成上级方向', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectCityList: ['杭州'],
        expectJobTypeRegExpStr: buildJobTypeRegExpFromNames([
          '招聘',
          'HRBP',
          '人力资源',
          '猎头顾问'
        ])
      })
      expect(prompt).not.toContain('职位方向：')
      expect(prompt).toContain('以下条件需全部匹配：职位类型包括「HRBP、人力资源、猎头顾问、招聘」')
      expect(prompt).not.toContain('^(?:')
    })

    it('同组叶子不概括成一级方向：前端类不能把 Android 卷进来', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectJobTypeRegExpStr: buildJobTypeRegExpFromNames([
          'JavaScript',
          '前端开发工程师'
        ])
      })
      // 「前端/移动开发」是一级方向，写进 Prompt 会让模型把同组 Android 也当成目标
      expect(prompt).not.toContain('职位方向：')
      expect(prompt).not.toContain('前端/移动开发')
      expect(prompt).toContain('职位类型包括「JavaScript、前端开发工程师」')
    })

    it('名称交替写成包含关系', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectJobNameRegExpStr: '招聘|人才引进|Recruit|人力资源|HR'
      })
      expect(prompt).toContain('职位名称包含「招聘、人才引进、Recruit、人力资源、HR」')
      expect(prompt).not.toContain('/招聘|')
    })

    it('排除正则写成不能包含', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectJobDescRegExpStr: '^(?!.*(外包|驻场))'
      })
      expect(prompt).toContain('职位描述不能包含「外包、驻场」')
    })

    it('复杂正则保留原文', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectJobDescRegExpStr: '^(?=.*微服务)(?!.*外包)'
      })
      expect(prompt).toContain('职位描述需匹配 /^(?=.*微服务)(?!.*外包)/')
    })

    it('跨职业族时不编造方向', () => {
      const prompt = buildPromptDraftFromRegexForm({
        expectJobTypeRegExpStr: buildJobTypeRegExpFromNames(['招聘', '前端开发工程师'])
      })
      expect(prompt).not.toContain('职位方向：')
      expect(prompt).toContain('职位类型包括「前端开发工程师、招聘」')
    })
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

  it('润色预算：优先用该模型的「解读最大输出 token」，否则用足够大的默认值', () => {
    expect(pickPolishMaxTokens({ explanationMaxTokens: 16384 })).toBe(16384)
    expect(pickPolishMaxTokens({})).toBe(DEFAULT_POLISH_MAX_TOKENS)
    expect(pickPolishMaxTokens({ explanationMaxTokens: 'abc' })).toBe(DEFAULT_POLISH_MAX_TOKENS)
  })

  it('LLM 润色消息：禁止无依据增删条件，正则只保留意图、不保留写法', () => {
    const messages = buildPromptPolishMessages({ draft: '只看北京', conditions: { cities: ['北京'] } })
    expect(messages).toHaveLength(2)
    expect(messages[0].content).toContain('严禁无依据地增删')
    expect(messages[0].content).toContain('不得保留任何正则表达式写法')
    expect(messages[0].content).toContain('自然语言')
    expect(messages[0].content).toContain('写错')
    expect(messages[0].content).toContain(PROMPT_PREMISE)
    expect(messages[0].content).toContain('第一行')
    expect(messages[1].content).toContain('只看北京')
    expect(messages[1].content).toContain('北京')
  })
})

describe('多计薪方式 Prompt', () => {
  const form = {
    expectSalaryTypeList: [1, 4],
    expectSalaryLow: 20,
    expectSalaryHigh: 35,
    expectSalaryCalculateWay: 1,
    expectSalaryDayYuanLow: 1000,
    expectSalaryDayYuanHigh: 1200
  }

  it('写明允许的计薪方式与各类型范围', () => {
    const { allowedText, segments } = formatSalaryTypesText(form)
    expect(allowedText).toBe('月薪 K、元/天')
    expect(segments).toEqual(['月薪 20K-35K', '1000-1200元/天'])
  })

  it('Prompt 里明确只投递哪些计薪方式', () => {
    const prompt = buildPromptDraftFromRegexForm(form)
    expect(prompt).toContain('只投递计薪方式为「月薪 K、元/天」的职位')
    expect(prompt).toContain('月薪 20K-35K')
    expect(prompt).toContain('1000-1200元/天')
  })

  it('一个都不勾选时明确说明配置无效', () => {
    const { allowedText } = formatSalaryTypesText({ expectSalaryTypeList: [] })
    expect(allowedText).toBe('无（配置无效）')
    expect(buildPromptDraftFromRegexForm({ expectSalaryTypeList: [] })).toContain(
      '没有选择任何计薪方式（配置无效）'
    )
  })

  it('五种类型与各自范围按固定顺序写入 Prompt', () => {
    const allTypes = {
      expectSalaryTypeList: [1, 2, 3, 4, 5],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectSalaryCalculateWay: 1,
      expectSalaryMonthYuanLow: 10000,
      expectSalaryMonthYuanHigh: 15000,
      expectSalaryWeekYuanLow: 1000,
      expectSalaryWeekYuanHigh: 1200,
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200,
      expectSalaryHourYuanLow: 100,
      expectSalaryHourYuanHigh: 500
    }
    const { allowedText, segments } = formatSalaryTypesText(allTypes)
    expect(allowedText).toBe('月薪 K、元/月、元/周、元/天、元/时')
    expect(segments).toEqual([
      '月薪 20K-35K',
      '10000-15000元/月',
      '1000-1200元/周',
      '1000-1200元/天',
      '100-500元/时'
    ])
    expect(buildPromptDraftFromRegexForm(allTypes)).toContain(
      '只投递计薪方式为「月薪 K、元/月、元/周、元/天、元/时」的职位'
    )
  })

  it('向导的五种计薪方式也进入结构化 Prompt', () => {
    const conditions = normalizeWizardToPromptConditions({
      salaryTypeList: [1, 2, 3, 4, 5],
      salaryLow: 20,
      salaryHigh: 35,
      salaryCalculateWay: 1,
      salaryMonthYuanLow: 10000,
      salaryMonthYuanHigh: 15000,
      salaryWeekYuanLow: 1000,
      salaryWeekYuanHigh: 1200,
      salaryDayYuanLow: 1000,
      salaryDayYuanHigh: 1200,
      salaryHourYuanLow: 100,
      salaryHourYuanHigh: 500
    })
    expect(conditions.salaryText).toBe(
      '只投递计薪方式为「月薪 K、元/月、元/周、元/天、元/时」的职位；薪资范围：' +
        '月薪 20K-35K、10000-15000元/月、1000-1200元/周、' +
        '1000-1200元/天、100-500元/时'
    )
    expect(renderPromptFromConditions(conditions)).toContain('100-500元/时')
  })
})
