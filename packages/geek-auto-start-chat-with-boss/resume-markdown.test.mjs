import { describe, expect, it } from 'vitest'
import { formatResumesForLlm, isResumeContentValid } from './resume-markdown.mjs'

const validContent = {
  name: '张三',
  expectJob: '前端工程师',
  geekWorkExpList: [
    {
      company: '示例公司',
      positionName: '前端',
      startYearMon: '2021-01',
      endYearMon: '2023-01',
      performance: '',
      workDescription: '- 前端开发'
    }
  ],
  geekProjExpList: [
    {
      name: '示例项目',
      startYearMon: '2022-01',
      endYearMon: '2022-06',
      roleName: '前端',
      projectDescription: '- 项目开发',
      performance: ''
    }
  ],
  educationList: []
}

describe('简历 LLM 投影', () => {
  it('有效性要求第一条工作经历公司名 + 第一条项目经历项目名', () => {
    expect(isResumeContentValid(validContent)).toBe(true)
    expect(
      isResumeContentValid({ ...validContent, geekProjExpList: [] })
    ).toBe(false)
    expect(
      isResumeContentValid({
        ...validContent,
        geekWorkExpList: [{ company: ' ', positionName: '前端' }]
      })
    ).toBe(false)
  })

  it('只输出启用且有效的简历', () => {
    const text = formatResumesForLlm([
      { alias: '有效简历', enabled: true, content: validContent },
      {
        alias: '无效简历',
        enabled: true,
        content: { name: '李四', geekWorkExpList: [], geekProjExpList: [] }
      },
      { alias: '停用简历', enabled: false, content: validContent }
    ])

    expect(text).toContain('# 简历：有效简历')
    expect(text).toContain('张三')
    expect(text).not.toContain('无效简历')
    expect(text).not.toContain('停用简历')
  })

  it('全部无效/停用时返回空串，调用方按不带简历匹配', () => {
    expect(
      formatResumesForLlm([
        {
          alias: '无效',
          enabled: true,
          content: { name: '李四', geekWorkExpList: [], geekProjExpList: [] }
        }
      ])
    ).toBe('')
    expect(formatResumesForLlm([])).toBe('')
  })
})
