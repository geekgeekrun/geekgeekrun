import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_JOB_FILTER_MAX_TOKENS,
  EXPERIENCE_MATCH_RULE_TEXT,
  JOB_DIRECTION_RULE_TEXT,
  EXCLUSION_RULE_TEXT,
  LlmJobFilterError,
  RESUME_MATCH_RULE_TEXT,
  SALARY_MATCH_RULE_TEXT,
  buildDetailFilterMessages,
  buildListFilterMessages,
  classifyJobDetailWithLlm,
  classifyJobListWithLlm,
  detailReasonTypeToHandlerKey,
  hasUsableLlmConfig,
  listReasonTypeToHandlerKey,
  normalizeDetailDecision,
  normalizeListDecision,
  parseLlmJson,
  pickJobFilterMaxTokens,
  pickUnanalyzedJobs,
  pickUsableLlmConfig,
  requestLlmJsonWithRetry,
  toListJobView
} from './llm-job-filter.mjs'

const validConfig = {
  enabled: true,
  providerCompleteApiUrl: 'https://api.example.com/v1',
  providerApiSecret: 'sk-test',
  model: 'gpt-x'
}

const completionOf = (payload) => ({
  choices: [{ message: { content: JSON.stringify(payload) } }]
})

describe('LLM 配置校验', () => {
  it('空/缺字段/非法 URL 都不可用', () => {
    expect(hasUsableLlmConfig([])).toBe(false)
    expect(hasUsableLlmConfig([{ ...validConfig, providerApiSecret: '' }])).toBe(false)
    expect(hasUsableLlmConfig([{ ...validConfig, model: '' }])).toBe(false)
    expect(hasUsableLlmConfig([{ ...validConfig, providerCompleteApiUrl: 'ftp://x' }])).toBe(false)
    expect(hasUsableLlmConfig([validConfig])).toBe(true)
  })

  it('单条配置不要求 enabled；多条只挑 enabled 的可用项', () => {
    expect(hasUsableLlmConfig([{ ...validConfig, enabled: false }])).toBe(true)
    expect(
      hasUsableLlmConfig([
        { ...validConfig, enabled: false },
        { ...validConfig, model: '' }
      ])
    ).toBe(false)
    expect(
      pickUsableLlmConfig([
        { ...validConfig, enabled: false },
        { ...validConfig, enabled: true, model: 'second' }
      ])?.model
    ).toBe('second')
  })
})

describe('prompt 构造与解析', () => {
  const jobs = [
    {
      encryptJobId: 'job-listed-1',
      brandName: '公司A',
      jobName: '前端',
      jobExperience: '3-5年',
      degreeName: '本科',
      salaryDesc: '20-35K',
      cityName: '北京',
      jobDescription: '不应出现在列表 prompt'
    }
  ]

  it('列表 prompt 只带列表字段，并明确要求 JSON 与下标', () => {
    const messages = buildListFilterMessages({ prompt: '只看北京', jobs })
    expect(messages).toHaveLength(2)
    expect(messages[0].content).toContain('mismatch')
    expect(messages[0].content).toContain('reasonType')
    // 列表阶段不能拿详情字段（活跃度等）做判定，否则目标公司职位会全被 unknown 跳过
    expect(messages[0].content).toContain('BOSS 活跃度')
    expect(messages[0].content).toContain('不参与列表判定')
    expect(messages[0].content).toContain('缺详情信息不算 unknown')
    expect(messages[0].content).toContain('进入详情复核')
    expect(messages[0].content).toContain(SALARY_MATCH_RULE_TEXT)
    expect(messages[0].content).toContain(EXPERIENCE_MATCH_RULE_TEXT)
    // 列表阶段没有职位描述，不能按方向口径误杀名称不标准的职位
    expect(messages[0].content).not.toContain(JOB_DIRECTION_RULE_TEXT)
    const userPayload = JSON.parse(messages[1].content)
    expect(userPayload.用户筛选要求).toBe('只看北京')
    expect(userPayload.职位列表[0]).toMatchObject({
      index: 0,
      id: 'job-listed-1',
      company: '公司A',
      experience: '3-5年',
      degree: '本科',
      salary: '20-35K',
      city: '北京'
    })
    expect(JSON.stringify(userPayload)).not.toContain('不应出现在列表 prompt')
    expect(userPayload.职位列表[0]).not.toHaveProperty('activeTimeDesc')
  })

  it('未提供简历时不带简历口径与字段', () => {
    const messages = buildListFilterMessages({ prompt: '只看北京', jobs })
    expect(messages[0].content).not.toContain(RESUME_MATCH_RULE_TEXT)
    expect(JSON.parse(messages[1].content)).not.toHaveProperty('我的简历')
  })

  it('提供简历时 system 增加口径、user 带我的简历', () => {
    const messages = buildListFilterMessages({
      prompt: '只看北京',
      jobs,
      resumeMarkdown: '# 姓名\n张三\n# 个人优势\n熟悉 Vue'
    })
    expect(messages[0].content).toContain(RESUME_MATCH_RULE_TEXT)
    const payload = JSON.parse(messages[1].content)
    expect(payload.我的简历).toContain('熟悉 Vue')
  })

  it('详情阶段同样支持简历输入', () => {
    const messages = buildDetailFilterMessages({
      prompt: '只看北京',
      job: { jobName: '前端', positionName: '研发' },
      resumeMarkdown: '简历内容'
    })
    expect(messages[0].content).toContain(RESUME_MATCH_RULE_TEXT)
    expect(JSON.parse(messages[1].content).我的简历).toBe('简历内容')
  })

  it.each([
    '20-35K',
    '10000-15000元/月',
    '1000-1200元/周',
    '1000-1200元/天',
    '100-500元/时',
  ])('列表 prompt 原样带出薪资文案：%s', (salaryDesc) => {
    const messages = buildListFilterMessages({
      prompt: '按薪资判断',
      jobs: [{ encryptJobId: 'job-salary', brandName: '公司A', salaryDesc }]
    })
    const payload = JSON.parse(messages[1].content)
    expect(payload.职位列表[0].salary).toBe(salaryDesc)
  })

  it.each([
    '20-35K',
    '10000-15000元/月',
    '1000-1200元/周',
    '1000-1200元/天',
    '100-500元/时',
  ])('详情 prompt 原样带出薪资文案：%s', (salaryDesc) => {
    const messages = buildDetailFilterMessages({
      prompt: '按薪资判断',
      job: { jobName: '前端', positionName: '研发', salaryDesc }
    })
    const payload = JSON.parse(messages[1].content)
    expect(payload.职位详情.salaryDesc).toBe(salaryDesc)
  })

  it('列表视图带职位 id，索引按本次发送数组计算', () => {
    expect(toListJobView({ encryptJobId: 'job-1', __index: 3 })).toMatchObject({
      index: 3,
      id: 'job-1'
    })
    expect(toListJobView({ encryptId: 'job-2', __index: 0 }).id).toBe('job-2')
    expect(toListJobView({ __index: 1 }).id).toBe('')
  })

  it('只挑未分析过的职位，缺失 id 的条目跳过', () => {
    const analyzed = new Set(['job-a'])
    const pending = pickUnanalyzedJobs(
      [{ encryptJobId: 'job-a' }, { encryptJobId: 'job-b' }, { encryptJobId: '' }, {}],
      analyzed
    )
    expect(pending.map((it) => it.encryptJobId)).toEqual(['job-b'])
  })

  it('详情 prompt 带职位名称/类型/描述/活跃度', () => {
    const messages = buildDetailFilterMessages({
      prompt: '要前端',
      job: {
        jobName: '前端',
        positionName: '研发',
        postDescription: '写代码',
        activeTimeDesc: '今日活跃'
      }
    })
    expect(messages[0].content).toContain(SALARY_MATCH_RULE_TEXT)
    expect(messages[0].content).toContain(EXPERIENCE_MATCH_RULE_TEXT)
    expect(messages[0].content).toContain(JOB_DIRECTION_RULE_TEXT)
    expect(messages[0].content).toContain(EXCLUSION_RULE_TEXT)
    const payload = JSON.parse(messages[1].content)
    expect(payload.职位详情).toMatchObject({
      jobName: '前端',
      positionName: '研发',
      postDescription: '写代码',
      activeTimeDesc: '今日活跃'
    })
  })

  it('薪资口径与确定性筛选一致：区间相交、端点闭合', () => {
    // 20-40K 与「月薪 40K以上」在 40K 相交，必须判符合；
    // 否则 AI 模式会比 salary-filter.mjs 更严，配置页规则与页面判定对不上。
    expect(SALARY_MATCH_RULE_TEXT).toContain('区间相交')
    expect(SALARY_MATCH_RULE_TEXT).toContain('20-40K')
    expect(SALARY_MATCH_RULE_TEXT).toContain('端点')
    expect(SALARY_MATCH_RULE_TEXT).toContain('年包')
  })

  it('经验口径按区间相交：2-10 年与 1-3 年相交应判符合', () => {
    // 职位「1-3 年」与期望「2-10 年」在 2-3 年相交，不能按「上限 3 年 < 下限 2 年」误判
    expect(EXPERIENCE_MATCH_RULE_TEXT).toContain('区间相交')
    expect(EXPERIENCE_MATCH_RULE_TEXT).toContain('2-10 年')
    expect(EXPERIENCE_MATCH_RULE_TEXT).toContain('1-3 年')
    expect(EXPERIENCE_MATCH_RULE_TEXT).toContain('端点')
    expect(EXPERIENCE_MATCH_RULE_TEXT).toContain('经验不限')
    // 正则表单允许勾多个离散经验选项，任一区间相交即符合
    expect(EXPERIENCE_MATCH_RULE_TEXT).toContain('多个经验区间')
  })

  it('方向口径：以职位描述的实际职责/工作内容/所需技能为准，优先于职位类型/名称', () => {
    // 招聘者可能选错 BOSS 职位类型；类型/名称匹配但描述属于另一方向时必须判不符
    expect(JOB_DIRECTION_RULE_TEXT).toContain('jobName')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('positionName')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('postDescription')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('jobDetail')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('实际职责')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('选错')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('游戏客户端')
    // 受众不只有研发：口径不能绑定 IT 行业术语，要覆盖销售/行政/产品等岗位
    expect(JOB_DIRECTION_RULE_TEXT).toContain('工作内容')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('所需技能')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('销售')
    expect(JOB_DIRECTION_RULE_TEXT).toContain('行政')
  })

  it('兼容 markdown 围栏与前后解释', () => {
    expect(parseLlmJson('解释\n```json\n{"match":true}\n```\n完')).toEqual({ match: true })
    expect(parseLlmJson('前缀 {"match":false} 后缀')).toEqual({ match: false })
    expect(() => parseLlmJson('没有 JSON')).toThrow()
  })
})

describe('结果规范化', () => {
  it('列表：match/mismatch 生效，未提及项为 unknown，shouldMark 只在 mismatch 有效', () => {
    const decisions = normalizeListDecision(
      {
        match: [{ index: 0 }],
        mismatch: [
          { index: 1, reasonType: 'city', score: 12, explain: '城市不在期望范围', reason: '城市不符', shouldMarkNotSuit: true },
          { index: 99, reasonType: 'city' }
        ],
        unknown: [2],
        // match 项即使误带 shouldMark 也不应生效
        extra: []
      },
      3
    )
    expect(decisions[0]).toMatchObject({ status: 'match', shouldMarkNotSuit: false })
    expect(decisions[1]).toMatchObject({
      status: 'mismatch',
      reasonType: 'city',
      matchScore: 12,
      explain: '城市不在期望范围',
      shouldMarkNotSuit: true
    })
    expect(decisions[2].status).toBe('unknown')
    expect(decisions[2].matchScore).toBe(-1)
    expect(decisions[2].explain).toBe('')
    expect(decisions).toHaveLength(3)
  })

  it('评分收敛到 0-100；缺失或非法时记 -1', () => {
    const decisions = normalizeListDecision(
      {
        match: [
          { index: 0, score: 120 },
          { index: 1, score: '88.6' },
          { index: 2, score: 'high' }
        ]
      },
      3
    )
    expect(decisions[0].matchScore).toBe(100)
    expect(decisions[1].matchScore).toBe(89)
    expect(decisions[2].matchScore).toBe(-1)
    expect(decisions[2].explain).toBe('')
  })

  it('详情：true/false/null 三态', () => {
    expect(normalizeDetailDecision({ match: true })).toMatchObject({
      status: 'match',
      matchScore: -1
    })
    expect(
      normalizeDetailDecision({
        match: false,
        reasonType: 'active',
        score: 5,
        explain: 'BOSS 长期不活跃',
        reason: '活跃度不符合',
        shouldMarkNotSuit: true
      })
    ).toMatchObject({
      status: 'mismatch',
      reasonType: 'active',
      matchScore: 5,
      explain: 'BOSS 长期不活跃',
      reason: '活跃度不符合',
      shouldMarkNotSuit: true
    })
    expect(normalizeDetailDecision({ match: null })).toMatchObject({ status: 'unknown' })
    expect(normalizeDetailDecision({})).toMatchObject({ status: 'unknown' })
  })

  it('原因类别映射到现有 handler', () => {
    expect(listReasonTypeToHandlerKey('company')).toBe('companyName')
    expect(listReasonTypeToHandlerKey('experience')).toBe('workExp')
    expect(listReasonTypeToHandlerKey('salary')).toBe('salary')
    expect(listReasonTypeToHandlerKey('city')).toBe('city')
    expect(listReasonTypeToHandlerKey('education')).toBe('jobDetail')
    expect(detailReasonTypeToHandlerKey('active')).toBe('active')
    expect(detailReasonTypeToHandlerKey('jobDetail')).toBe('jobDetail')
  })
})

describe('请求与重试', () => {
  it('失败两次后第三次成功，共请求 3 次', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error('net'))
      .mockRejectedValueOnce(new Error('net'))
      .mockResolvedValueOnce(completionOf({ match: true }))
    const result = await requestLlmJsonWithRetry({
      llmConfig: validConfig,
      messages: [],
      request,
      logger: { error: () => {} },
      retryDelayMs: 0
    })
    expect(result).toEqual({
      payload: { match: true },
      rawContent: JSON.stringify({ match: true }),
      thinkingContent: ''
    })
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('三次都失败时抛 LlmJobFilterError，而不是静默放行', async () => {
    const request = vi.fn().mockRejectedValue(new Error('down'))
    await expect(
      requestLlmJsonWithRetry({
        llmConfig: validConfig,
        messages: [],
        request,
        logger: { error: () => {} },
      retryDelayMs: 0
      })
    ).rejects.toMatchObject({ name: 'LlmJobFilterError', code: 'LLM_UNAVAILABLE' })
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('输出被 max_tokens 截断（finish_reason=length）时报错并给出排查指引', async () => {
    const request = vi.fn().mockResolvedValue({
      choices: [{ message: { content: '{"match":[{"index":0' }, finish_reason: 'length' }]
    })
    await expect(
      requestLlmJsonWithRetry({
        llmConfig: validConfig,
        messages: [],
        request,
        logger: { error: () => {} },
        retryDelayMs: 0
      })
    ).rejects.toMatchObject({
      name: 'LlmJobFilterError',
      message: expect.stringContaining('模型输出被截断（达到最大 token 上限）')
    })
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('返回合法 JSON 但缺少分类数组时报错，并提示减少每次分析职位数', async () => {
    // 截断后解析器只抠出第一条完整记录对象（详情阶段形状）
    const request = vi.fn().mockResolvedValue(
      completionOf({ index: 0, score: 88, explain: 'x', reason: 'y' })
    )
    const message = String(
      await classifyJobListWithLlm({
        llmConfig: validConfig,
        prompt: 'p',
        jobs: [{ brandName: 'A' }],
        request,
        logger: { error: () => {} },
        retryDelayMs: 0
      }).catch((err) => err.message)
    )
    expect(message).toContain('缺少 match/mismatch/unknown 数组')
    expect(message).toContain('每次分析职位数')
  })

  it('分类函数返回规范化结果，使用注入的 request', async () => {
    const listRequest = vi.fn().mockResolvedValue(
      completionOf({
        match: [{ index: 0 }],
        mismatch: [{ index: 1, reasonType: 'salary', shouldMarkNotSuit: true }]
      })
    )
    const list = await classifyJobListWithLlm({
      llmConfig: validConfig,
      prompt: 'p',
      jobs: [{ brandName: 'A' }, { brandName: 'B' }],
      request: listRequest
    })
    expect(list[0].status).toBe('match')
    expect(list[1]).toMatchObject({ status: 'mismatch', reasonType: 'salary' })

    const detailRequest = vi.fn().mockResolvedValue(
      completionOf({ match: false, reasonType: 'jobDetail', shouldMarkNotSuit: true })
    )
    const detail = await classifyJobDetailWithLlm({
      llmConfig: validConfig,
      prompt: 'p',
      job: { jobName: 'X' },
      request: detailRequest
    })
    expect(detail).toMatchObject({
      status: 'mismatch',
      reasonType: 'jobDetail',
      shouldMarkNotSuit: true
    })
  })

  it('AI 列表不按薪资类型本地过滤，五种原文都交给模型', async () => {
    const salaryDescs = [
      '20-35K',
      '10000-15000元/月',
      '1000-1200元/周',
      '1000-1200元/天',
      '100-500元/时'
    ]
    const jobs = salaryDescs.map((salaryDesc, index) => ({
      encryptJobId: `job-${index}`,
      brandName: `公司${index}`,
      salaryDesc
    }))
    const request = vi.fn().mockResolvedValue(
      completionOf({ match: jobs.map((_, index) => ({ index })) })
    )
    const decisions = await classifyJobListWithLlm({
      llmConfig: validConfig,
      // 用户只提时薪，本地也绝不能替模型筛掉其它四种类型
      prompt: '只投递元/时 100-500',
      jobs,
      request
    })
    expect(decisions).toHaveLength(salaryDescs.length)
    expect(decisions.every((decision) => decision.status === 'match')).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    const messages = request.mock.calls[0][1]
    const payload = JSON.parse(messages[1].content)
    expect(payload.职位列表.map((it) => it.salary)).toEqual(salaryDescs)
  })

  it('AI 详情把原始薪资文案交给模型', async () => {
    const request = vi.fn().mockResolvedValue(completionOf({ match: true }))
    await classifyJobDetailWithLlm({
      llmConfig: validConfig,
      prompt: '只投递日薪 1000-1200',
      job: { jobName: '前端', salaryDesc: '1000-1200元/天' },
      request
    })
    const messages = request.mock.calls[0][1]
    const payload = JSON.parse(messages[1].content)
    expect(payload.职位详情.salaryDesc).toBe('1000-1200元/天')
  })

  it('列表判定把模型原始响应交给 onResponse，回调抛错不影响结果', async () => {
    const request = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: '说明\n```json\n{"match":[{"index":0,"score":90}]}\n```',
            reasoning_content: '  先看城市  '
          }
        }
      ]
    })
    const calls = []
    const decisions = await classifyJobListWithLlm({
      llmConfig: validConfig,
      prompt: 'p',
      jobs: [{ brandName: 'A' }],
      request,
      onResponse: (info) => {
        calls.push(info)
        throw new Error('log down')
      }
    })
    expect(decisions[0].status).toBe('match')
    expect(calls).toHaveLength(1)
    expect(calls[0].payload).toEqual({ match: [{ index: 0, score: 90 }] })
    expect(calls[0].rawContent).toContain('"match"')
    expect(calls[0].thinkingContent).toBe('先看城市')
    expect(calls[0].decisions[0]).toMatchObject({ status: 'match', matchScore: 90 })
  })

  it('列表响应缺少分类数组时重试，而不是把整批职位静默记为 unknown', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(completionOf({ index: 0, score: 88, explain: '详情形态' }))
      .mockResolvedValueOnce(
        completionOf({ match: [{ index: 0 }], mismatch: [], unknown: [] })
      )
    const decisions = await classifyJobListWithLlm({
      llmConfig: validConfig,
      prompt: 'p',
      jobs: [{ brandName: 'A' }],
      request,
      retryDelayMs: 0,
      logger: { error: () => {} }
    })
    expect(request).toHaveBeenCalledTimes(2)
    expect(decisions[0].status).toBe('match')
  })

  it('列表响应始终不是分类结构时抛错，不静默跳过整批', async () => {
    const request = vi.fn().mockResolvedValue(completionOf({ index: 0 }))
    await expect(
      classifyJobListWithLlm({
        llmConfig: validConfig,
        prompt: 'p',
        jobs: [{ brandName: 'A' }],
        request,
        retries: 0,
        logger: { error: () => {} }
      })
    ).rejects.toMatchObject({ name: 'LlmJobFilterError' })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('深度思考内容随判定一起返回，并挂到每条列表决策上', async () => {
    const request = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              match: [{ index: 0, score: 90 }],
              mismatch: [{ index: 1, reasonType: 'salary', score: 10 }]
            }),
            reasoning_content: '  先看城市，再看薪资  '
          }
        }
      ]
    })
    const decisions = await classifyJobListWithLlm({
      llmConfig: validConfig,
      prompt: 'p',
      jobs: [{ brandName: 'A' }, { brandName: 'B' }],
      request
    })
    expect(decisions[0].thinkingContent).toBe('先看城市，再看薪资')
    expect(decisions[1].thinkingContent).toBe('先看城市，再看薪资')
  })

  it('请求参数使用较大的 max_tokens（推理模型的思考也占这个预算）', async () => {
    const request = vi.fn().mockResolvedValue(completionOf({ match: true }))
    await requestLlmJsonWithRetry({
      llmConfig: validConfig,
      messages: [],
      request,
      logger: { error: () => {} },
      retryDelayMs: 0
    })
    expect(request.mock.calls[0][2]).toMatchObject({
      maxTokens: DEFAULT_JOB_FILTER_MAX_TOKENS,
      temperature: 0.1
    })
  })

  it('预算优先用该模型的「解读最大输出 token」，且不低于 4096', () => {
    expect(pickJobFilterMaxTokens({ explanationMaxTokens: 16384 })).toBe(16384)
    expect(pickJobFilterMaxTokens({})).toBe(DEFAULT_JOB_FILTER_MAX_TOKENS)
    expect(pickJobFilterMaxTokens({ explanationMaxTokens: 100 })).toBe(4096)
    expect(pickJobFilterMaxTokens({ explanationMaxTokens: 'abc' })).toBe(
      DEFAULT_JOB_FILTER_MAX_TOKENS
    )
  })
})
