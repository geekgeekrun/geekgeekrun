import { describe, it, expect } from 'vitest'
import {
  buildResumeImportMessages,
  normalizeImportedResume,
  RESUME_IMPORT_SYSTEM_TEXT
} from './resume-import.mjs'

describe('resume-import buildResumeImportMessages', () => {
  it('纯文本：带文件名，按单文件解析', () => {
    const [system, user] = buildResumeImportMessages({
      texts: [{ name: '简历.pdf', text: '张三，前端工程师' }]
    })
    expect(system.content).toBe(RESUME_IMPORT_SYSTEM_TEXT)
    expect(system.content).toContain('一个文件')
    expect(user.role).toBe('user')
    expect(user.content).toContain('【文件：简历.pdf】\n张三，前端工程师')
    expect(user.content).toContain('解析为一份结构化简历')
  })

  it('有图片时使用文本 + image_url 内容数组', () => {
    const [system, user] = buildResumeImportMessages({
      texts: [{ name: 'a.md', text: '文本' }],
      imageUrls: ['data:image/png;base64,AAA']
    })
    expect(system.content).toBe(RESUME_IMPORT_SYSTEM_TEXT)
    expect(Array.isArray(user.content)).toBe(true)
    expect(user.content[0]).toEqual({ type: 'text', text: expect.stringContaining('文本') })
    expect(user.content[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,AAA' }
    })
  })

  it('空输入也生成合法的 user 消息', () => {
    const [, user] = buildResumeImportMessages({})
    expect(user.content).toContain('解析为一份结构化简历')
  })
})

describe('resume-import normalizeImportedResume', () => {
  it('规范日期、薪资、HTML 与列表', () => {
    const content = normalizeImportedResume(
      JSON.stringify({
        name: ' Wade ',
        birthday: '1998年3月',
        expectSalary: ['20k', '40k'],
        workStartYearMon: '2019',
        userDescription: '<b>两年</b><br>UI 经验',
        geekWorkExpList: [
          {
            company: '中科软',
            positionName: '前端',
            startYearMon: '2021.08',
            endYearMon: '2024-02',
            workDescription: '<p>负责病案系统</p>'
          }
        ],
        geekProjExpList: [{ name: '项目 A', startYearMon: '2022', endYearMon: '' }],
        educationList: [
          { school: '广州大学', degree: '本科', startYear: '2015', endYear: '2019' }
        ]
      })
    )
    expect(content.name).toBe('Wade')
    expect(content.birthday).toBe('1998-03')
    expect(content.expectSalary).toEqual(['20', '40'])
    expect(content.workStartYearMon).toBe('2019')
    expect(content.userDescription).toBe('两年\nUI 经验')
    expect(content.geekWorkExpList[0]).toMatchObject({
      company: '中科软',
      startYearMon: '2021-08',
      endYearMon: '2024-02',
      workDescription: '负责病案系统'
    })
    expect(content.geekProjExpList[0]).toMatchObject({ name: '项目 A', startYearMon: '2022' })
    expect(content.educationList[0]).toMatchObject({
      school: '广州大学',
      startYear: '2015',
      endYear: '2019'
    })
  })

  it('缺失字段补空、过滤全空经历', () => {
    const content = normalizeImportedResume('{"name":"李四","geekWorkExpList":[{}]}')
    expect(content.expectSalary).toEqual(['', ''])
    expect(content.geekWorkExpList).toEqual([])
    expect(content.educationList).toEqual([])
    expect(content.phone).toBe('')
  })

  it('接受带说明文字与代码围栏的输出', () => {
    const content = normalizeImportedResume('以下是结果：\n```json\n{"name":"王五"}\n```')
    expect(content.name).toBe('王五')
  })

  it('非 JSON 抛错', () => {
    expect(() => normalizeImportedResume('不是 JSON')).toThrow()
  })

  it('全空结果按失败处理', () => {
    expect(() => normalizeImportedResume('{"geekWorkExpList":[]}')).toThrow('EMPTY_RESUME')
  })
})
