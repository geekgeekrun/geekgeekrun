import { describe, it, expect } from 'vitest'
import {
  formatResumeJsonToMarkdown,
  checkIsResumeContentValid,
  resumeContentEnoughDetect
} from './resume'

const makeContent = (overrides = {}) => ({
  name: '张三',
  workYearDesc: '5 年',
  expectJob: '前端工程师',
  userDescription: '熟悉 Vue 与 Node.js',
  geekWorkExpList: [
    {
      company: 'ACME 公司',
      positionName: '高级前端',
      startYearMon: '2020-01',
      endYearMon: '2023-01',
      performance: '主导重构',
      workDescription: '负责核心模块开发'
    }
  ],
  geekProjExpList: [
    {
      name: '监控平台',
      startYearMon: '2021-01',
      endYearMon: '2022-01',
      roleName: '负责人',
      projectDescription: '搭建前端监控',
      performance: '错误率下降 30%'
    }
  ],
  expectSalary: ['20K', '30K'] as [string, string],
  ...overrides
})

describe('common/utils/resume formatResumeJsonToMarkdown', () => {
  it('包含基本信息、工作经历、项目经历各标题', () => {
    const md = formatResumeJsonToMarkdown({ content: makeContent() })
    expect(md).toContain('# 姓名\n张三')
    expect(md).toContain('# 工作年限\n5 年')
    expect(md).toContain('# 工作经历')
    expect(md).toContain('## ACME 公司')
    expect(md).toContain('# 项目经历')
    expect(md).toContain('## 监控平台')
  })

  it('过滤空的基本信息字段', () => {
    const md = formatResumeJsonToMarkdown({
      content: makeContent({ workYearDesc: '   ', userDescription: '' })
    })
    expect(md).not.toContain('# 工作年限')
    expect(md).not.toContain('# 个人优势')
    expect(md).toContain('# 姓名')
  })

  it('无有效工作经历时不输出「工作经历」段', () => {
    const md = formatResumeJsonToMarkdown({
      content: makeContent({
        geekWorkExpList: [{ company: '  ', positionName: '', workDescription: '', performance: '' }]
      })
    })
    expect(md).not.toContain('# 工作经历')
  })

  it('无有效项目经历时不输出「项目经历」段', () => {
    const md = formatResumeJsonToMarkdown({
      content: makeContent({
        geekProjExpList: [{ name: '', roleName: '', projectDescription: '', performance: '' }]
      })
    })
    expect(md).not.toContain('# 项目经历')
  })
})

describe('common/utils/resume checkIsResumeContentValid', () => {
  it('含项目名与公司名时有效', () => {
    expect(checkIsResumeContentValid({ content: makeContent() })).toBeTruthy()
  })

  it('缺 content 时无效', () => {
    // @ts-expect-error 故意传入非法结构
    expect(checkIsResumeContentValid({})).toBeFalsy()
    // @ts-expect-error 故意传入 null
    expect(checkIsResumeContentValid(null)).toBeFalsy()
  })

  it('首个项目经历名为空时无效', () => {
    expect(
      checkIsResumeContentValid({
        content: makeContent({
          geekProjExpList: [{ name: '   ', roleName: '', projectDescription: '', performance: '' }]
        })
      })
    ).toBeFalsy()
  })

  it('首个工作经历公司为空时无效', () => {
    expect(
      checkIsResumeContentValid({
        content: makeContent({
          geekWorkExpList: [
            { company: '', positionName: '', workDescription: '', performance: '' }
          ]
        })
      })
    ).toBeFalsy()
  })
})

describe('common/utils/resume resumeContentEnoughDetect', () => {
  it('内容充足（markdown 长度 > 800）时为真', () => {
    const longText = '负责核心模块的架构设计与落地实施，'.repeat(60)
    const content = makeContent({
      geekWorkExpList: [
        {
          company: 'ACME 公司',
          positionName: '高级前端',
          startYearMon: '2020-01',
          endYearMon: '2023-01',
          performance: longText,
          workDescription: longText
        }
      ]
    })
    const detected = resumeContentEnoughDetect({ content })
    // 前置校验：确认构造的 markdown 确实超过阈值
    expect(formatResumeJsonToMarkdown({ content }).length).toBeGreaterThan(800)
    expect(detected).toBe(true)
  })

  it('内容过短时为假', () => {
    const content = makeContent({
      name: '李',
      workYearDesc: '',
      expectJob: '',
      userDescription: '',
      geekWorkExpList: [],
      geekProjExpList: []
    })
    expect(resumeContentEnoughDetect({ content })).toBe(false)
  })

  it('缺 content 时为假（falsy）', () => {
    // @ts-expect-error 故意传入非法结构
    expect(resumeContentEnoughDetect({})).toBeFalsy()
  })
})
