import { describe, expect, it } from 'vitest'
import { evaluateJobForRegexFilters } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-evaluator.mjs'
import expectJobFilterTemplateList from './expectJobFilterTemplateList'

const REGEX_KEYS = [
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr'
] as const

describe('职位详情筛选模板', () => {
  it('每个模板的正则都能编译（配置页按 ig、运行时按 im）', () => {
    for (const template of expectJobFilterTemplateList) {
      for (const key of REGEX_KEYS) {
        const pattern = template.config[key]
        if (!pattern) continue
        expect(() => new RegExp(pattern, 'ig'), `${template.name} / ${key}`).not.toThrow()
        expect(() => new RegExp(pattern, 'im'), `${template.name} / ${key}`).not.toThrow()
      }
    }
  })

  describe('前端开发工程师（不考虑外包、兼职）', () => {
    const template = expectJobFilterTemplateList.find(
      (it) => it.name === '前端开发工程师（不考虑外包、兼职）'
    )!
    const run = (job: Record<string, string>) =>
      evaluateJobForRegexFilters({
        job,
        // 本用例只验证职位详情模板；全选计薪方式 = 薪资维度不参与
        config: { ...template.config, expectSalaryTypeList: [1, 2, 3, 4, 5] }
      }).matched

    it('模板存在', () => {
      expect(template).toBeTruthy()
    })

    it('真外包 / 兼职 / 短期 / 驻场 → 被排除', () => {
      for (const description of [
        '前端开发，我们是外包公司。',
        '前端开发，需要驻场。',
        '前端开发，接受外派。',
        '前端开发（兼职）。',
        '前端开发，短期项目。'
      ]) {
        expect(run({ jobName: '前端工程师', positionName: '前端开发', description }), description).toBe(
          false
        )
      }
    })

    it('说自己「非外包 / 不是外包 / 不接受外包 / 不驻场」的职位 → 不被误拦', () => {
      for (const description of [
        '前端开发，公司自研产品，非外包。',
        '前端开发，不是外包岗位。',
        '前端开发，本岗位不接受外包，不驻场。',
        '前端开发，非兼职，长期稳定。'
      ]) {
        expect(run({ jobName: '前端工程师', positionName: '前端开发', description }), description).toBe(
          true
        )
      }
    })

    it('职位名称里带否定说法同理', () => {
      expect(
        run({ jobName: '前端工程师（非外包）', positionName: '前端开发', description: '负责前端开发。' })
      ).toBe(true)
      expect(
        run({ jobName: '前端工程师（外包）', positionName: '前端开发', description: '负责前端开发。' })
      ).toBe(false)
    })

    it('原有的「必须是前端」条件仍然生效', () => {
      expect(
        run({ jobName: 'Java 工程师', positionName: 'Java', description: '负责后端开发，非外包。' })
      ).toBe(false)
    })
  })
})
