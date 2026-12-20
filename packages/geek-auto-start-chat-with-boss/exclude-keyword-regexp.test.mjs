import { describe, expect, it } from 'vitest'
import { evaluateJobForRegexFilters } from './filter-evaluator.mjs'
import { buildExcludeKeywordsLookahead, upgradeExcludeLookaheads } from './exclude-keyword-regexp.mjs'

/** 与运行时一致：'im' 编译，文本已去掉换行。true = 职位通过（没被排除）。 */
function passes(pattern, description) {
  return new RegExp(pattern, 'im').test(description.replace(/\n/g, ''))
}

const EXCLUDE = `^${buildExcludeKeywordsLookahead(['外包', '驻场', '外派'])}`

describe('buildExcludeKeywordsLookahead：排除，但不把被否定的说法算进去', () => {
  describe('真的是外包/驻场 → 仍被排除', () => {
    it.each([
      '我们是外包公司，项目周期短。',
      '需要驻场开发，地点在客户现场。',
      '接受外派到客户处。',
      '负责项目外包交付。',
      '不限经验，外包团队长期招人。', // 否定词被逗号隔开
      '不要求学历，接受驻场。',
      '不加班，外包项目居多。', // 否定词与关键词相隔不到 4 字，但中间有逗号——不是同一分句
      '无经验，驻场办公。',
      '无论是外包还是自研，我们都做。', // 「无论」不是否定
      '不仅承接外包项目，也做自研。', // 「不仅」不是否定
      '不管外包还是驻场都要能适应。' // 「不管」不是否定
    ])('%s', (description) => {
      expect(passes(EXCLUDE, description)).toBe(false)
    })
  })

  describe('在说「不是外包 / 不驻场」→ 不应被误拦', () => {
    it.each([
      '公司自研产品，非外包，不驻场。',
      '不是外包岗位，直接对接业务方。',
      '本岗位不接受外包。',
      '绝非外包，团队稳定。',
      '并非外包性质。',
      '没有外包，没有驻场。',
      '无外包，无驻场，不外派。',
      '无需驻场，远程协作。',
      '外包勿扰。',
      '外包请绕行，谢谢。',
      '驻场不需要。',
      '不是纯外包项目，自有产品线。' // 否定词与关键词之间隔了一个字
    ])('%s', (description) => {
      expect(passes(EXCLUDE, description)).toBe(true)
    })
  })

  it('同一段描述里有被否定的、也有没被否定的 → 仍然排除', () => {
    expect(passes(EXCLUDE, '非外包团队，但本岗位需要驻场。')).toBe(false)
    expect(passes(EXCLUDE, '我们不是外包。另外有一个外包项目组。')).toBe(false)
  })

  it('没有任何关键词的职位照常通过', () => {
    expect(passes(EXCLUDE, '负责前端工程化，使用 Vue 与 TypeScript。')).toBe(true)
    expect(passes(EXCLUDE, '')).toBe(true)
  })

  it('已知局限：否定词离关键词太远（超过 4 字）时仍会被排除', () => {
    // 「不接受外派或外包」：对 外派 是紧邻否定，对 外包 隔了 5 个字——保守起见按未否定处理
    expect(passes(`^${buildExcludeKeywordsLookahead(['外包'])}`, '不接受外派或外包。')).toBe(false)
  })

  it('与「必须包含」条件组合', () => {
    const pattern = `^(?=.*(前端|vue))${buildExcludeKeywordsLookahead(['外包', '驻场'])}`
    expect(passes(pattern, '前端开发，非外包，不驻场。')).toBe(true)
    expect(passes(pattern, '前端开发，需要驻场。')).toBe(false)
    expect(passes(pattern, '后端开发，非外包。')).toBe(false) // 没有前端/vue
  })

  it('关键词里的正则元字符会被转义', () => {
    const pattern = `^${buildExcludeKeywordsLookahead(['C++', '.NET'])}`
    expect(passes(pattern, '使用 Java 与 Go 开发。')).toBe(true)
    expect(passes(pattern, '使用 C++ 开发。')).toBe(false)
    expect(passes(pattern, '使用 .NET 开发。')).toBe(false)
  })

  it('空关键词给空串，不产生会匹配一切的断言', () => {
    expect(buildExcludeKeywordsLookahead([])).toBe('')
    expect(buildExcludeKeywordsLookahead(['', '  '])).toBe('')
  })

  it('长文本不卡顿（没有灾难性回溯）', () => {
    const long = '负责前端工程化与组件库建设，保障线上稳定。'.repeat(2000)
    const started = Date.now()
    expect(passes(EXCLUDE, long)).toBe(true)
    expect(passes(EXCLUDE, `${long}需要驻场。`)).toBe(false)
    expect(Date.now() - started).toBeLessThan(500)
  })

  it('运行时评估器实测：被否定的职位通过、真外包被拦', () => {
    const config = {
      expectJobDescRegExpStr: EXCLUDE,
      jobDetailRegExpMatchLogic: 1,
      expectSalaryTypeList: [1, 2, 3, 4, 5]
    }
    const run = (description) =>
      evaluateJobForRegexFilters({ job: { description }, config }).matched
    expect(run('自研产品，非外包。')).toBe(true)
    expect(run('外包项目，需要驻场。')).toBe(false)
  })
})

describe('upgradeExcludeLookaheads：把朴素的排除写法升级', () => {
  it.each([
    ['^(?!.*(外包|驻场))', ['外包', '驻场']],
    ['^(?!.*(?:外包|驻场))', ['外包', '驻场']],
    ['^(?!.*外包)', ['外包']]
  ])('%s', (plain, keywords) => {
    expect(upgradeExcludeLookaheads(plain)).toBe(`^${buildExcludeKeywordsLookahead(keywords)}`)
  })

  it('升级后行为与手写的一致：被否定的通过、真的被拦', () => {
    const upgraded = upgradeExcludeLookaheads('^(?!.*(外包|驻场))')
    expect(passes(upgraded, '非外包，不驻场。')).toBe(true)
    expect(passes(upgraded, '需要驻场。')).toBe(false)
  })

  it('保留同一个正则里其它部分', () => {
    const out = upgradeExcludeLookaheads('^(?=.*(前端|vue))(?!.*(?:外包|兼职))')
    expect(out.startsWith('^(?=.*(前端|vue))')).toBe(true)
    expect(out).toContain('(?<!')
    expect(passes(out, '前端开发，非外包。')).toBe(true)
    expect(passes(out, '前端开发，兼职。')).toBe(false)
  })

  it('幂等：升级过的不会被再升级', () => {
    const once = upgradeExcludeLookaheads('^(?!.*(外包|驻场))')
    expect(upgradeExcludeLookaheads(once)).toBe(once)
  })

  it('带正则语法的排除断言原样不动（不猜）', () => {
    for (const pattern of [
      '^(?!.*(\\bFE\\b|外包))',
      '^(?!.*(外包(项目)?))',
      '^(?!.*[外驻]场)',
      '^(?=.*(前端|vue))', // 不是排除
      '前端|vue'
    ]) {
      expect(upgradeExcludeLookaheads(pattern)).toBe(pattern)
    }
  })

  it('空值与非字符串原样返回', () => {
    expect(upgradeExcludeLookaheads('')).toBe('')
    expect(upgradeExcludeLookaheads(undefined)).toBeUndefined()
  })
})
