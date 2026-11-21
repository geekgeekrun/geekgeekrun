import { describe, expect, it } from 'vitest'
import { evaluateJobForRegexFilters } from './filter-evaluator.mjs'
import { upgradeExcludeLookaheads } from './exclude-keyword-regexp.mjs'
import {
  BOSS_CITY_NAMES,
  RULE_FIELD_DEFAULTS,
  RULE_FIELD_UNAVAILABLE_REASONS,
  RULE_GENERATION_EXAMPLES,
  WORK_EXP_OPTIONS,
  buildRuleGenerationMessages,
  describeRuleFields,
  normalizeJobTypeRegExpValue,
  normalizeRuleGenerationResult,
  parseAndNormalizeRuleGeneration,
  parseRuleGenerationJson
} from './filter-rule-generator.mjs'

describe('filter-rule-generator', () => {
  it('解析裸 JSON 与 fenced JSON', () => {
    expect(parseRuleGenerationJson('{"a":1}')).toEqual({ a: 1 })
    expect(parseRuleGenerationJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseRuleGenerationJson('说明文字 {"a":1} 结束')).toEqual({ a: 1 })
  })

  it('非 JSON 抛错', () => {
    expect(() => parseRuleGenerationJson('not json')).toThrow('RULE_RESPONSE_NOT_JSON')
    expect(() => parseRuleGenerationJson('')).toThrow('EMPTY_RULE_RESPONSE')
  })

  it('多个围栏时跳过示例，取最终 JSON', () => {
    expect(
      parseRuleGenerationJson('```json\n{不是 JSON}\n```\n```json\n{"a":1}\n```')
    ).toEqual({ a: 1 })
  })

  it('规范化所有支持的字段', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectCompanies: [' 字节跳动 ', '美团', ''],
      blockCompanyNameRegExpStr: ' 外包 ',
      expectCityList: [' 北京 ', ''],
      expectSalaryLow: '20',
      expectSalaryHigh: 35,
      expectSalaryCalculateWay: '2',
      expectWorkExpList: ['3-5年'],
      jobDetailRegExpMatchLogic: 2,
      expectJobNameRegExpStr: ' 前端 ',
      expectJobTypeRegExpStr: 'Java',
      expectJobDescRegExpStr: 'Vue',
      markAsNotActiveSelectedTimeRange: '3日内活跃',
      unknown: 'ignore'
    })
    expect(fields).toEqual({
      // 公司数据不足：模型返回了也不采用
      expectCompanies: '',
      blockCompanyNameRegExpStr: '',
      expectCityList: ['北京'],
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectSalaryCalculateWay: 2,
      expectSalaryMonthYuanLow: null,
      expectSalaryMonthYuanHigh: null,
      expectSalaryWeekYuanLow: null,
      expectSalaryWeekYuanHigh: null,
      expectSalaryDayYuanLow: null,
      expectSalaryDayYuanHigh: null,
      expectSalaryHourYuanLow: null,
      expectSalaryHourYuanHigh: null,
      expectWorkExpList: ['3-5年'],
      jobDetailRegExpMatchLogic: 2,
      expectJobNameRegExpStr: '前端',
      expectJobTypeRegExpStr: '^(?:Java)$',
      expectJobDescRegExpStr: 'Vue',
      markAsNotActiveSelectedTimeRange: 10
    })
    expect(errors).toEqual([])
  })

  it('缺失字段全部回落默认值', () => {
    const { fields, errors } = normalizeRuleGenerationResult({})
    expect(fields).toEqual(RULE_FIELD_DEFAULTS)
    expect(errors).toEqual([])
  })

  it('非法值回落默认值并报告错误', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectCompanies: 123,
      expectCityList: ['北京', 1],
      expectSalaryLow: -1,
      expectSalaryCalculateWay: 9,
      jobDetailRegExpMatchLogic: 9,
      markAsNotActiveSelectedTimeRange: -1,
      expectJobNameRegExpStr: '['
    })
    expect(fields).toEqual(RULE_FIELD_DEFAULTS)
    // expectCompanies 不再生成，不参与校验；其余 6 个非法值各报一条
    expect(errors).toHaveLength(6)
  })

  it('薪资/匹配逻辑/活跃度允许 0 或枚举值', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryCalculateWay: 1,
      jobDetailRegExpMatchLogic: 1,
      markAsNotActiveSelectedTimeRange: 0
    })
    expect(fields.expectSalaryCalculateWay).toBe(1)
    expect(fields.jobDetailRegExpMatchLogic).toBe(1)
    expect(fields.markAsNotActiveSelectedTimeRange).toBe(0)
    expect(errors).toEqual([])
  })

  it('预览字段保留顺序和可读值', () => {
    expect(
      describeRuleFields({ expectJobNameRegExpStr: '前端', expectCityList: ['北京', '上海'] })
    ).toEqual([
      { key: 'expectJobNameRegExpStr', label: '职位名称正则', value: '前端' },
      { key: 'expectCityList', label: '工作地', value: '北京、上海' }
    ])
    expect(
      describeRuleFields({
        expectSalaryCalculateWay: 2,
        jobDetailRegExpMatchLogic: 2,
        markAsNotActiveSelectedTimeRange: 0
      })
    ).toEqual([
      { key: 'expectSalaryCalculateWay', label: '薪资计算方式', value: '年包' },
      { key: 'jobDetailRegExpMatchLogic', label: '职位详情正则匹配逻辑', value: '任一匹配' },
      { key: 'markAsNotActiveSelectedTimeRange', label: '不活跃时间', value: '不筛选' }
    ])
  })

  it('活跃度使用项目表达并映射到滑块下标', () => {
    expect(
      normalizeRuleGenerationResult({ markAsNotActiveSelectedTimeRange: '本月活跃' }).fields
        .markAsNotActiveSelectedTimeRange
    ).toBe(7)
    expect(
      normalizeRuleGenerationResult({ markAsNotActiveSelectedTimeRange: '不筛选' }).fields
        .markAsNotActiveSelectedTimeRange
    ).toBe(0)
    expect(
      normalizeRuleGenerationResult({ markAsNotActiveSelectedTimeRange: '3日内活跃' }).fields
        .markAsNotActiveSelectedTimeRange
    ).toBe(10)
    const invalid = normalizeRuleGenerationResult({
      markAsNotActiveSelectedTimeRange: '很久以前活跃'
    })
    expect(invalid.fields.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(invalid.errors).toHaveLength(1)
  })

  it('预览显示不活跃时间项目表达', () => {
    expect(
      describeRuleFields({ markAsNotActiveSelectedTimeRange: 7 })
    ).toEqual([{ key: 'markAsNotActiveSelectedTimeRange', label: '不活跃时间', value: '本月活跃' }])
  })

  it('职位类型正则收敛到 BOSS 枚举：精确叶子', () => {
    const result = normalizeJobTypeRegExpValue('Java')
    expect(result.pattern).toBe('^(?:Java)$')
    expect(result.names).toEqual(['Java'])
    expect(result.errors).toEqual([])

    const regExp = new RegExp(result.pattern, 'im')
    expect(regExp.test('Java')).toBe(true)
    expect(regExp.test('JavaScript')).toBe(false)
  })

  it('职位类型正则收敛到 BOSS 枚举：二级分类展开全部子类型', () => {
    const result = normalizeJobTypeRegExpValue('后端开发')
    expect(result.errors).toEqual([])
    expect(result.names).toContain('后端开发')
    expect(result.names).toContain('Java')
    expect(result.names).toContain('Golang')
    expect(result.names).toContain('C/C++')

    const regExp = new RegExp(result.pattern, 'im')
    expect(regExp.test('Java')).toBe(true)
    expect(regExp.test('Golang')).toBe(true)
    expect(regExp.test('C/C++')).toBe(true)
    expect(regExp.test('前端开发工程师')).toBe(false)
  })

  it('职位类型正则支持锚点/分组/转义/顿号写法', () => {
    const cases = [
      '^(?:Java|C/C\\+\\+|Node\\.js)$',
      'Java|C/C\\+\\+|Node\\.js',
      'Java、C/C++、Node.js',
      'Java|C/C++,Node.js'
    ]
    for (const input of cases) {
      const result = normalizeJobTypeRegExpValue(input)
      expect(result.errors).toEqual([])
      expect(result.names).toEqual(expect.arrayContaining(['Java', 'C/C++', 'Node.js']))
      const regExp = new RegExp(result.pattern, 'im')
      expect(regExp.test('Java')).toBe(true)
      expect(regExp.test('C/C++')).toBe(true)
      expect(regExp.test('Node.js')).toBe(true)
    }
  })

  it('职位类型正则忽略非枚举名称并报告错误', () => {
    const partial = normalizeJobTypeRegExpValue('后端开发|不存在的职位')
    expect(partial.pattern).not.toBe('')
    expect(new RegExp(partial.pattern, 'im').test('Java')).toBe(true)
    expect(partial.errors).toHaveLength(1)
    expect(partial.errors[0]).toContain('不存在的职位')

    const allInvalid = normalizeJobTypeRegExpValue('Java 开发|乱七八糟')
    expect(allInvalid.pattern).toBe('')
    expect(allInvalid.names).toEqual([])
    expect(allInvalid.errors).toHaveLength(2)

    expect(normalizeJobTypeRegExpValue(123)).toEqual({
      pattern: '',
      names: [],
      errors: ['职位类型正则必须是字符串，已重置默认值']
    })
    expect(normalizeJobTypeRegExpValue('   ')).toEqual({ pattern: '', names: [], errors: [] })
    expect(normalizeJobTypeRegExpValue(['Java', 'Python']).names).toEqual(['Java', 'Python'])
  })

  it('生成结果里的职位类型字段走枚举校验', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectJobTypeRegExpStr: '后端开发'
    })
    expect(errors).toEqual([])
    expect(String(fields.expectJobTypeRegExpStr)).toBe(
      normalizeJobTypeRegExpValue('后端开发').pattern
    )
    expect(new RegExp(String(fields.expectJobTypeRegExpStr), 'im').test('Golang')).toBe(true)

    const invalid = normalizeRuleGenerationResult({
      expectJobTypeRegExpStr: 'Java|乱写'
    })
    expect(invalid.fields.expectJobTypeRegExpStr).toBe('^(?:Java)$')
    expect(invalid.errors).toHaveLength(1)
    expect(invalid.errors[0]).toContain('乱写')
  })

  it('提示词要求严格 JSON 且包含全部字段和默认值约定', () => {
    const messages = buildRuleGenerationMessages('北京前端，本科')
    expect(messages).toHaveLength(2)
    expect(messages[0].content).toContain('严格 JSON')
    expect(messages[0].content).toContain('不要编造')
    expect(messages[0].content).toContain('expectCompanies')
    expect(messages[0].content).toContain('markAsNotActiveSelectedTimeRange')
    expect(messages[0].content).toContain('系统会用默认值补齐')
    expect(messages[0].content).toContain('3日内活跃')
    expect(messages[0].content).toContain('BOSS 职位类型目录')
    expect(messages[0].content).toContain('后端开发')
    expect(messages[0].content).toContain('Java')
    expect(messages[1].content).toContain('北京前端，本科')
  })

  describe('提示词：语义、取值清单与示例', () => {
    const system = () => buildRuleGenerationMessages('x')[0].content

    it('讲清正则是“命中才通过”，排除要用负向先行断言', () => {
      expect(system()).toContain('命中才通过')
      expect(system()).toContain('^(?!.*(C|D))')
      expect(system()).toContain('^(?=.*(A|B))(?!.*(C|D))')
      // 把最容易写反的那一种明说出来
      expect(system()).toContain('不能**单独写 C|D')
    })

    it('提示词告诉模型：朴素写法即可，系统会自动处理否定说法', () => {
      expect(system()).toContain('自动把它升级成能识别否定说法的版本')
      expect(system()).toContain('非外包')
    })

    it('职位关键词先判断职业族，不按名称里的相同字展开', () => {
      expect(system()).toContain('先判断每个关键词属于哪个职业族')
      expect(system()).toContain('约 90% 以上')
      expect(system()).toContain('招聘运营')
      expect(system()).toContain('用户运营')
      expect(system()).toContain('产品运营')
    })

    it('薪资单位随计算方式变：月薪 K、年包万元', () => {
      expect(system()).toContain('月薪(1)是 K')
      expect(system()).toContain('年包(2)是万元')
    })

    it('给出配置页的工作经验可选项与城市目录', () => {
      for (const name of WORK_EXP_OPTIONS) expect(system()).toContain(name)
      expect(system()).toContain('城市目录：')
      for (const name of ['北京', '杭州', '深圳']) expect(system()).toContain(name)
    })

    it('公司字段因数据不足不生成，预览里说明原因', () => {
      expect(system()).toContain('当前版本没有可用的公司库数据')
      expect(system()).toContain('始终留空')
      expect(
        describeRuleFields({ expectCompanies: '', blockCompanyNameRegExpStr: '' })
      ).toEqual([
        {
          key: 'expectCompanies',
          label: '期望投递公司',
          value: RULE_FIELD_UNAVAILABLE_REASONS.expectCompanies
        },
        {
          key: 'blockCompanyNameRegExpStr',
          label: '不希望投递公司正则',
          value: RULE_FIELD_UNAVAILABLE_REASONS.blockCompanyNameRegExpStr
        }
      ])
    })

    it('示例原样出现在提示词里', () => {
      for (const example of RULE_GENERATION_EXAMPLES) {
        expect(system()).toContain(example.用户要求)
        expect(system()).toContain(JSON.stringify(example.输出))
      }
    })

    it('示例本身是合法配置：走一遍校验零错误，且取值原样保留', () => {
      for (const example of RULE_GENERATION_EXAMPLES) {
        const { fields, errors } = normalizeRuleGenerationResult(example.输出)
        expect(errors, example.用户要求).toEqual([])
        for (const [key, value] of Object.entries(example.输出)) {
          if (key === 'expectJobTypeRegExpStr') continue // 职位类型由枚举重新拼装
          // 名称/描述里朴素的排除断言会被升级成识别否定说法的版本，其余原样保留
          const expected =
            key === 'expectJobNameRegExpStr' || key === 'expectJobDescRegExpStr'
              ? upgradeExcludeLookaheads(value)
              : value
          expect(fields[key], `${example.用户要求} / ${key}`).toEqual(expected)
        }
      }
    })

    it('示例里的排除写法在运行时真的能排除（而“单独写 C|D”会反过来）', () => {
      const [first] = RULE_GENERATION_EXAMPLES
      const { fields } = normalizeRuleGenerationResult(first.输出)
      const config = {
        expectJobDescRegExpStr: fields.expectJobDescRegExpStr,
        jobDetailRegExpMatchLogic: 1,
        expectSalaryTypeList: [1, 2, 3, 4, 5]
      }
      const clean = { description: '负责前端工程化，使用 Vue 与 TypeScript。' }
      const outsourced = { description: '负责前端开发，需要驻场办公。' }
      const travelling = { description: '岗位需要频繁出差。' }
      expect(evaluateJobForRegexFilters({ job: clean, config }).matched).toBe(true)
      expect(evaluateJobForRegexFilters({ job: outsourced, config }).matched).toBe(false)
      expect(evaluateJobForRegexFilters({ job: travelling, config }).matched).toBe(false)
      // 说的是“不是外包/不驻场/无需出差”的职位不该被误拦——排除断言已被升级成识别否定说法
      expect(fields.expectJobDescRegExpStr).toContain('(?<!')
      for (const description of [
        '自研产品，非外包，不驻场。',
        '不是外包岗位，无需出差。',
        '本岗位不接受外包。'
      ]) {
        expect(evaluateJobForRegexFilters({ job: { description }, config }).matched, description).toBe(
          true
        )
      }

      // 反面教材：提示词明说“不能单独写 C|D”，这里钉住它为什么——干净的职位反而被拦掉
      const wrongWay = {
        expectJobDescRegExpStr: '外包|驻场|出差',
        jobDetailRegExpMatchLogic: 1,
        expectSalaryTypeList: [1, 2, 3, 4, 5]
      }
      expect(evaluateJobForRegexFilters({ job: clean, config: wrongWay }).matched).toBe(false)
      expect(evaluateJobForRegexFilters({ job: outsourced, config: wrongWay }).matched).toBe(true)
    })
  })

  describe('排除断言自动升级：不把“非外包 / 不是外包”当外包', () => {
    it('名称/描述正则里朴素的排除写法被升级，运行时对否定说法放行', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectJobDescRegExpStr: '^(?!.*(外包|驻场))',
        expectJobNameRegExpStr: '^(?=.*(前端))(?!.*(?:兼职|外包))'
      })
      expect(errors).toEqual([])
      expect(fields.expectJobDescRegExpStr).toContain('(?<!')
      expect(fields.expectJobNameRegExpStr.startsWith('^(?=.*(前端))')).toBe(true)

      const config = {
        expectJobDescRegExpStr: fields.expectJobDescRegExpStr,
        jobDetailRegExpMatchLogic: 1,
        expectSalaryTypeList: [1, 2, 3, 4, 5]
      }
      const run = (description) =>
        evaluateJobForRegexFilters({ job: { description }, config }).matched
      expect(run('我们是非外包团队，不驻场。')).toBe(true)
      expect(run('外包项目，需要驻场。')).toBe(false)
    })

    it('只升级名称/描述；屏蔽公司正则不再生成，保持空', () => {
      const { fields } = normalizeRuleGenerationResult({
        blockCompanyNameRegExpStr: '^(?!.*(外包))',
        expectJobDescRegExpStr: '^(?!.*(\\bFE\\b|外包))'
      })
      expect(fields.blockCompanyNameRegExpStr).toBe('')
      expect(fields.expectJobDescRegExpStr).toBe('^(?!.*(\\bFE\\b|外包))')
    })

    it('公司字段始终留空：模型返回公司名单与屏蔽正则也不采用', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectCompanies: ['字节跳动', '美团'],
        blockCompanyNameRegExpStr: '外包|人力资源'
      })
      expect(fields.expectCompanies).toBe('')
      expect(fields.blockCompanyNameRegExpStr).toBe('')
      expect(errors).toEqual([])
    })

    it('不含排除断言的正则不受影响', () => {
      const { fields } = normalizeRuleGenerationResult({ expectJobDescRegExpStr: '微服务|Vue' })
      expect(fields.expectJobDescRegExpStr).toBe('微服务|Vue')
    })
  })

  describe('校验收敛到配置页的合法取值', () => {
    it('工作经验可选项与配置页下拉一致（只不含“不限”）', () => {
      expect([...WORK_EXP_OPTIONS]).toEqual([
        '在校生',
        '应届生',
        '经验不限',
        '1年以内',
        '1-3年',
        '3-5年',
        '5-10年',
        '10年以上'
      ])
    })

    it('工作经验：原样选项保留，按下拉顺序排列并去重', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectWorkExpList: ['10年以上', '3-5年', '3-5年', ' 1-3年 ']
      })
      expect(fields.expectWorkExpList).toEqual(['1-3年', '3-5年', '10年以上'])
      expect(errors).toEqual([])
    })

    it('工作经验：“不限”表示不限制；“在校生”可选，自造说法被忽略并报告', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectWorkExpList: ['不限', '在校生', '3年以上', '1-3年']
      })
      expect(fields.expectWorkExpList).toEqual(['在校生', '1-3年'])
      expect(errors).toHaveLength(1)
      expect(errors[0]).toContain('3年以上')
    })

    it('工作经验：全是不可识别的值 → 回落为不限制，而不是原样放行', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectWorkExpList: ['三年左右']
      })
      expect(fields.expectWorkExpList).toEqual([])
      expect(errors).toHaveLength(1)
    })

    it('城市目录取自城市选择器：含常见城市，不含“全国”', () => {
      expect(BOSS_CITY_NAMES).toEqual(expect.arrayContaining(['北京', '上海', '杭州', '深圳']))
      expect(BOSS_CITY_NAMES).not.toContain('全国')
      expect(new Set(BOSS_CITY_NAMES).size).toBe(BOSS_CITY_NAMES.length)
    })

    it('城市：“杭州市”收敛成“杭州”，去重；“全国/不限”按不限制处理', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectCityList: ['杭州市', '杭州', '北京', '全国']
      })
      expect(fields.expectCityList).toEqual(['杭州', '北京'])
      expect(errors).toEqual([])
    })

    it('城市：不在目录里的名称被忽略并报告', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectCityList: ['北京', '火星']
      })
      expect(fields.expectCityList).toEqual(['北京'])
      expect(errors).toEqual(['城市“火星”不在 BOSS 城市目录中，已忽略'])
    })

    it('薪资：保留两位小数，上下限颠倒时互换并提示', () => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectSalaryLow: 35.126,
        expectSalaryHigh: 20
      })
      expect(fields.expectSalaryLow).toBe(20)
      expect(fields.expectSalaryHigh).toBe(35.13)
      expect(errors).toEqual(['薪资下限大于上限，已互换'])
    })

    it('薪资：年包按万元，数值像是把 K 写进来了就提醒单位（不改值）', () => {
      const suspicious = normalizeRuleGenerationResult({
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 300
      })
      expect(suspicious.fields.expectSalaryLow).toBe(300)
      expect(suspicious.errors).toHaveLength(1)
      expect(suspicious.errors[0]).toContain('万元')

      const normal = normalizeRuleGenerationResult({
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 30,
        expectSalaryHigh: 50
      })
      expect(normal.errors).toEqual([])
    })

    it('薪资：月薪的合理数值不报警', () => {
      const { errors } = normalizeRuleGenerationResult({
        expectSalaryCalculateWay: 1,
        expectSalaryLow: 20,
        expectSalaryHigh: 35
      })
      expect(errors).toEqual([])
    })

    it.each([
      { label: '元/月', type: 2, key: 'expectSalaryMonthYuanLow', value: 200001 },
      { label: '元/周', type: 3, key: 'expectSalaryWeekYuanLow', value: 100001 },
      { label: '元/天', type: 4, key: 'expectSalaryDayYuanLow', value: 100001 },
      { label: '元/时', type: 5, key: 'expectSalaryHourYuanLow', value: 10001 }
    ])('薪资：$label 数值偏大时提示单位，但不改值', ({ label, type, key, value }) => {
      const { fields, errors } = normalizeRuleGenerationResult({
        expectSalaryTypeList: [type],
        [key]: value
      })
      expect(fields[key]).toBe(value)
      expect(errors).toHaveLength(1)
      expect(errors[0]).toContain('偏大')
      expect(errors[0]).toContain(label)
    })

    it('预览：薪资标签的单位跟着计算方式走', () => {
      const month = describeRuleFields({ expectSalaryCalculateWay: 1, expectSalaryLow: 20 })
      const annual = describeRuleFields({ expectSalaryCalculateWay: 2, expectSalaryLow: 30 })
      expect(month.find((it) => it.key === 'expectSalaryLow')?.label).toBe('薪资下限（K）')
      expect(annual.find((it) => it.key === 'expectSalaryLow')?.label).toBe('薪资下限（万）')
    })
  })

  describe('Prompt 兜底职位类型', () => {
    it('模型漏掉职位类型时，从用户 Prompt 匹配枚举并填入', () => {
      const { fields, errors } = normalizeRuleGenerationResult(
        { expectJobNameRegExpStr: '前端' },
        { prompt: '找前端工作' }
      )
      expect(fields.expectJobTypeRegExpStr).toBe(
        normalizeJobTypeRegExpValue('前端开发工程师').pattern
      )
      expect(errors).toEqual([])
    })

    it('模型已给出合法职位类型时不覆盖', () => {
      const { fields } = normalizeRuleGenerationResult(
        { expectJobTypeRegExpStr: 'Java' },
        { prompt: '找前端工作' }
      )
      expect(fields.expectJobTypeRegExpStr).toBe(normalizeJobTypeRegExpValue('Java').pattern)
    })

    it('模型给了非枚举名称时，Prompt 兜底成功并清掉“已忽略”错误', () => {
      const { fields, errors } = normalizeRuleGenerationResult(
        { expectJobTypeRegExpStr: '前端' },
        { prompt: '找前端工作' }
      )
      expect(new RegExp(fields.expectJobTypeRegExpStr, 'i').test('前端开发工程师')).toBe(true)
      expect(errors.some((error) => error.startsWith('职位类型'))).toBe(false)
    })

    it('没有 Prompt 或匹配不上时保持空串', () => {
      expect(normalizeRuleGenerationResult({}).fields.expectJobTypeRegExpStr).toBe('')
      expect(
        normalizeRuleGenerationResult({}, { prompt: '找份工作' }).fields.expectJobTypeRegExpStr
      ).toBe('')
    })

    it('职位名称正则作为提示，排除否定语境里的类型', () => {
      const { fields } = normalizeRuleGenerationResult(
        { expectJobNameRegExpStr: '前端' },
        { prompt: '前端，不要 Java' }
      )
      const pattern = new RegExp(fields.expectJobTypeRegExpStr, 'i')
      expect(pattern.test('前端开发工程师')).toBe(true)
      expect(pattern.test('Java')).toBe(false)
    })

    it('生成入口用 parseAndNormalizeRuleGeneration 统一兜底', () => {
      const { fields } = parseAndNormalizeRuleGeneration(
        JSON.stringify({ expectJobNameRegExpStr: '前端' }),
        { prompt: '找前端工作' }
      )
      expect(fields.expectJobTypeRegExpStr).toBe(
        normalizeJobTypeRegExpValue('前端开发工程师').pattern
      )
    })
  })
})

describe('多计薪方式生成', () => {
  it('规范化计薪方式与四组元区间', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryTypeList: ['4', 4, 9, 1],
      expectSalaryDayYuanLow: '1000',
      expectSalaryDayYuanHigh: 1200
    })
    expect(errors).toEqual([])
    expect(fields.expectSalaryTypeList).toEqual([1, 4])
    expect(fields.expectSalaryDayYuanLow).toBe(1000)
    expect(fields.expectSalaryDayYuanHigh).toBe(1200)
  })

  it('计薪方式为空或非法时回落默认 [1] 并报告', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryTypeList: [0, 9, 'x']
    })
    expect(fields.expectSalaryTypeList).toEqual([1])
    expect(errors.some((it) => it.includes('计薪方式'))).toBe(true)
  })

  it('元/天上下限颠倒时互换并提示单位', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryTypeList: [4],
      expectSalaryDayYuanLow: 1200,
      expectSalaryDayYuanHigh: 1000
    })
    expect(fields.expectSalaryDayYuanLow).toBe(1000)
    expect(fields.expectSalaryDayYuanHigh).toBe(1200)
    expect(errors).toEqual(['元/天 薪资下限大于上限，已互换'])
  })

  it('预览使用计薪方式与单位标签', () => {
    const entries = describeRuleFields({
      expectSalaryTypeList: [1, 4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200
    })
    expect(entries.find((it) => it.key === 'expectSalaryTypeList')?.value).toBe('月薪 K、元/天')
    expect(entries.find((it) => it.key === 'expectSalaryDayYuanLow')?.label).toBe(
      '元/天薪资下限'
    )
    expect(entries.find((it) => it.key === 'expectSalaryDayYuanLow')?.value).toBe('1000')
  })

  const yuanRangeCases = [
    {
      type: 2,
      unit: '元/月',
      lowKey: 'expectSalaryMonthYuanLow',
      highKey: 'expectSalaryMonthYuanHigh'
    },
    {
      type: 3,
      unit: '元/周',
      lowKey: 'expectSalaryWeekYuanLow',
      highKey: 'expectSalaryWeekYuanHigh'
    },
    {
      type: 4,
      unit: '元/天',
      lowKey: 'expectSalaryDayYuanLow',
      highKey: 'expectSalaryDayYuanHigh'
    },
    {
      type: 5,
      unit: '元/时',
      lowKey: 'expectSalaryHourYuanLow',
      highKey: 'expectSalaryHourYuanHigh'
    }
  ]

  it.each(yuanRangeCases)('规范化 $unit 的类型与范围', ({ type, lowKey, highKey }) => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryTypeList: [type],
      [lowKey]: '1000',
      [highKey]: 1200
    })
    expect(errors).toEqual([])
    expect(fields.expectSalaryTypeList).toEqual([type])
    expect(fields[lowKey]).toBe(1000)
    expect(fields[highKey]).toBe(1200)
    for (const caseItem of yuanRangeCases) {
      if (caseItem.lowKey !== lowKey) expect(fields[caseItem.lowKey]).toBeNull()
      if (caseItem.highKey !== highKey) expect(fields[caseItem.highKey]).toBeNull()
    }
  })

  it.each(yuanRangeCases)('$unit 上下限颠倒时互换并提示单位', ({ type, unit, lowKey, highKey }) => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryTypeList: [type],
      [lowKey]: 1200,
      [highKey]: 1000
    })
    expect(fields[lowKey]).toBe(1000)
    expect(fields[highKey]).toBe(1200)
    expect(errors).toEqual([`${unit} 薪资下限大于上限，已互换`])
  })

  it.each(yuanRangeCases)('$unit 预览使用对应字段标签', ({ lowKey, highKey, unit }) => {
    const entries = describeRuleFields({ [lowKey]: 1000, [highKey]: 1200 })
    expect(entries.find((it) => it.key === lowKey)).toMatchObject({
      label: `${unit}薪资下限`,
      value: '1000'
    })
    expect(entries.find((it) => it.key === highKey)).toMatchObject({
      label: `${unit}薪资上限`,
      value: '1200'
    })
  })

  it('预览把五种计薪方式按固定顺序展示', () => {
    const entries = describeRuleFields({
      expectSalaryTypeList: [1, 2, 3, 4, 5]
    })
    expect(entries.find((it) => it.key === 'expectSalaryTypeList')?.value).toBe(
      '月薪 K、元/月、元/周、元/天、元/时'
    )
  })
})
