import { describe, it, expect } from 'vitest'
import {
  formatResumeJsonToMarkdown,
  formatResumeForLlm,
  formatResumeForExport,
  checkIsResumeContentValid,
  resumeContentEnoughDetect,
  normalizeResumeContent,
  normalizeResumeFile,
  removeResumeEntry,
  createResumeEntry,
  pickEnabledResumes,
  hasValidEnabledResume,
  formatResumesForLlm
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
    expect(checkIsResumeContentValid({})).toBeFalsy()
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
    expect(resumeContentEnoughDetect({})).toBeFalsy()
  })
})

describe('common/utils/resume normalizeResumeContent', () => {
  it('历史内容缺少新字段时补空值', () => {
    const content = normalizeResumeContent(makeContent())
    expect(content.birthday).toBe('')
    expect(content.email).toBe('')
    expect(content.educationList).toEqual([])
    expect(content.expectSalary).toEqual(['20K', '30K'])
  })

  it('非字符串字段置空，未知键保留', () => {
    const content = normalizeResumeContent({
      name: 123,
      email: { a: 1 },
      futureField: 'keep-me'
    }) as unknown as Record<string, unknown>
    expect(content.name).toBe('')
    expect(content.email).toBe('')
    expect(content.futureField).toBe('keep-me')
  })

  it('数字薪资转为字符串', () => {
    const content = normalizeResumeContent({ expectSalary: [20, 30] })
    expect(content.expectSalary).toEqual(['20', '30'])
  })

  it('教育经历字段被补齐', () => {
    const content = normalizeResumeContent({
      educationList: [{ school: '广州大学', degree: '本科', startYear: '2015', endYear: '2019' }]
    })
    expect(content.educationList?.[0]).toEqual({
      school: '广州大学',
      degree: '本科',
      startYear: '2015',
      endYear: '2019',
      major: '',
      inSchoolDescription: ''
    })
  })
})

describe('common/utils/resume normalizeResumeFile', () => {
  const legacyFile = () => [
    { name: '旧简历', updateTime: 1700000000000, content: makeContent() }
  ]

  it('历史单条读成一条简历，并补齐 id/alias/name 镜像', () => {
    const entries = normalizeResumeFile(legacyFile())
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      id: 'legacy-0',
      alias: '旧简历',
      name: '旧简历',
      source: 'manual',
      createdAt: 1700000000000,
      updatedAt: 1700000000000
    })
    expect(entries[0].content.name).toBe('张三')
  })

  it('已移除默认字段：旧文件里的 isDefault 被忽略', () => {
    const entries = normalizeResumeFile([
      { id: 'a', alias: 'A', isDefault: true, content: makeContent() },
      { id: 'b', alias: 'B', isDefault: true, content: makeContent() }
    ])
    expect(entries[0]).not.toHaveProperty('isDefault')
    expect(entries[1]).not.toHaveProperty('isDefault')
  })

  it('别名回退顺序：alias → name → content.name → 简历N', () => {
    const entries = normalizeResumeFile([
      { id: 'a', name: '条目名', content: makeContent({ name: '内容名' }) },
      { id: 'b', content: makeContent({ name: '内容名2' }) },
      { id: 'c', content: makeContent({ name: '' }) }
    ])
    expect(entries.map((entry) => entry.alias)).toEqual(['条目名', '内容名2', '简历3'])
  })

  it('非数组、空数组、无效条目返回空数组或跳过', () => {
    expect(normalizeResumeFile(null)).toEqual([])
    expect(normalizeResumeFile({})).toEqual([])
    expect(normalizeResumeFile([1, 'x', null, { id: 'a', content: makeContent() }])).toHaveLength(1)
  })

  it('导入来源与元信息被保留', () => {
    const [entry] = normalizeResumeFile([
      {
        id: 'a',
        alias: '导入',
        source: 'import',
        importMeta: { fileNames: ['简历.pdf'], parsedAt: 1, model: 'm' },
        content: makeContent()
      }
    ])
    expect(entry.source).toBe('import')
    expect(entry.importMeta).toEqual({ fileNames: ['简历.pdf'], parsedAt: 1, model: 'm' })
  })
})

describe('common/utils/resume 库操作', () => {
  const entries = () =>
    normalizeResumeFile([
      { id: 'a', alias: 'A', content: makeContent() },
      { id: 'b', alias: 'B', content: makeContent() },
      { id: 'c', alias: 'C', content: makeContent() }
    ])

  it('删除条目后保留其余顺序', () => {
    const next = removeResumeEntry(entries(), 'a')
    expect(next.map((entry) => entry.id)).toEqual(['b', 'c'])
  })

  it('删除全部后为空数组', () => {
    expect(removeResumeEntry(entries(), 'a')).toHaveLength(2)
    expect(removeResumeEntry([], 'a')).toEqual([])
  })

  it('createResumeEntry 生成 rs_ 前缀 id 与缺省别名', () => {
    const entry = createResumeEntry({ content: makeContent() })
    expect(entry.id.startsWith('rs_')).toBe(true)
    expect(entry.alias).toBe('简历1')
    expect(entry.source).toBe('manual')
  })
})

describe('common/utils/resume LLM 投影与导出投影', () => {
  const contentWithPii = () =>
    makeContent({
      birthday: '1998-03',
      expectCity: '北京',
      email: 'wade@example.com',
      phone: '13800000000',
      workStartYearMon: '2019-07',
      gender: '男',
      wechat: 'wade_wechat',
      hometown: '浙江杭州',
      politicalStatus: '群众',
      educationList: [
        {
          school: '广州大学',
          degree: '本科',
          startYear: '2015',
          endYear: '2019',
          major: '计算机科学与技术',
          inSchoolDescription: '担任学生会技术部部长'
        }
      ]
    })

  it('LLM 投影包含参加工作时间、任职时间与教育经历', () => {
    const md = formatResumeForLlm(contentWithPii())
    expect(md).toContain('# 参加工作时间\n2019-07')
    expect(md).toContain('任职时间\n2020-01 至 2023-01')
    expect(md).toContain('# 教育经历')
    expect(md).toContain('## 广州大学')
    expect(md).toContain('在校经历\n担任学生会技术部部长')
  })

  it('LLM 投影不包含任何个人信息与期望薪资/期望城市', () => {
    const md = formatResumeForLlm(contentWithPii())
    for (const value of [
      '1998-03',
      '北京',
      'wade@example.com',
      '13800000000',
      '男',
      'wade_wechat',
      '浙江杭州',
      '群众',
      '20K',
      '30K'
    ]) {
      expect(md).not.toContain(value)
    }
  })

  it('导出投影包含全部个人信息', () => {
    const md = formatResumeForExport(contentWithPii())
    for (const value of [
      '1998-03',
      '北京',
      'wade@example.com',
      '13800000000',
      '男',
      'wade_wechat',
      '浙江杭州',
      '群众',
      '20K - 30K'
    ]) {
      expect(md).toContain(value)
    }
  })

  it('只有年份的时间显示为「至今」或区间', () => {
    const md = formatResumeForLlm(
      makeContent({
        geekWorkExpList: [
          {
            company: 'ACME 公司',
            positionName: '前端',
            startYearMon: '2020-01',
            endYearMon: null,
            workDescription: '开发',
            performance: ''
          }
        ]
      })
    )
    expect(md).toContain('任职时间\n2020-01 至今')
  })
})

describe('common/utils/resume 启用开关与多简历投影', () => {
  const entries = () =>
    normalizeResumeFile([
      { id: 'a', alias: 'A', content: makeContent() },
      { id: 'b', alias: 'B', enabled: false, content: makeContent() },
      { id: 'c', alias: 'C', content: makeContent() }
    ])

  it('缺省 enabled 视为 true，显式 false 保留', () => {
    const list = entries()
    expect(list.map((entry) => entry.enabled)).toEqual([true, false, true])
    expect(createResumeEntry({ content: makeContent() }).enabled).toBe(true)
    expect(createResumeEntry({ content: makeContent(), enabled: false }).enabled).toBe(false)
  })

  it('pickEnabledResumes 只保留启用项', () => {
    expect(pickEnabledResumes(entries()).map((entry) => entry.id)).toEqual(['a', 'c'])
    expect(pickEnabledResumes(null)).toEqual([])
  })

  it('hasValidEnabledResume 至少一份启用且有效', () => {
    expect(hasValidEnabledResume(entries())).toBe(true)
    const invalid = normalizeResumeFile([
      { id: 'x', alias: 'X', enabled: false, content: makeContent() },
      {
        id: 'y',
        alias: 'Y',
        content: makeContent({ geekWorkExpList: [{ company: '' }], geekProjExpList: [{ name: '' }] })
      }
    ])
    expect(hasValidEnabledResume(invalid)).toBe(false)
    expect(hasValidEnabledResume([])).toBe(false)
  })

  it('formatResumesForLlm 按别名分节且不包含关闭项', () => {
    const md = formatResumesForLlm(entries())
    expect(md).toContain('# 简历：A')
    expect(md).toContain('# 简历：C')
    expect(md).not.toContain('# 简历：B')
    expect(md).toContain('# 姓名\n张三')
  })

  it('没有启用项时投影为空串', () => {
    expect(formatResumesForLlm([{ alias: 'X', enabled: false, content: makeContent() }])).toBe('')
    expect(formatResumesForLlm(null)).toBe('')
  })
})
