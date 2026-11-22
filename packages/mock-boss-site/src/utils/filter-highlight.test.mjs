import { describe, expect, it } from 'vitest'
import { aiDecisionFieldMatches } from './filter-highlight.mjs'

// AI 相关字段的中性值：null 表示不着色
const neutral = {
  jobName: null,
  jobType: null,
  jobDesc: null,
  city: null,
  experience: null,
  salary: null,
  active: null
}

describe('AI 模式字段高亮', () => {
  it('详情阶段通过：相关字段淡绿，职位描述保持中性', () => {
    expect(aiDecisionFieldMatches({ stage: 'detail', decision: { status: 'match' } })).toEqual({
      ...neutral,
      jobName: true,
      jobType: true,
      city: true,
      experience: true,
      salary: true,
      active: true
    })
  })

  it('详情阶段不通过：只标 reasonType 指向的字段红，其余中性', () => {
    expect(
      aiDecisionFieldMatches({
        stage: 'detail',
        decision: { status: 'mismatch', reasonType: 'salary' }
      })
    ).toEqual({ ...neutral, salary: false })
    expect(
      aiDecisionFieldMatches({
        stage: 'detail',
        decision: { status: 'mismatch', reasonType: 'city' }
      })
    ).toEqual({ ...neutral, city: false })
    expect(
      aiDecisionFieldMatches({
        stage: 'detail',
        decision: { status: 'mismatch', reasonType: 'experience' }
      })
    ).toEqual({ ...neutral, experience: false })
    expect(
      aiDecisionFieldMatches({
        stage: 'detail',
        decision: { status: 'mismatch', reasonType: 'active' }
      })
    ).toEqual({ ...neutral, active: false })
    expect(
      aiDecisionFieldMatches({
        stage: 'detail',
        decision: { status: 'mismatch', reasonType: 'jobDetail' }
      })
    ).toEqual({ ...neutral, jobName: false, jobType: false, jobDesc: false })
  })

  it('列表阶段通过只是进入详情复核，不提前标绿', () => {
    expect(
      aiDecisionFieldMatches({ stage: 'list', decision: { status: 'match' } })
    ).toEqual(neutral)
  })

  it('未知 / 无判定全部中性', () => {
    expect(
      aiDecisionFieldMatches({ stage: 'detail', decision: { status: 'unknown' } })
    ).toEqual(neutral)
    expect(aiDecisionFieldMatches(null)).toEqual(neutral)
    expect(aiDecisionFieldMatches({ stage: 'detail', decision: null })).toEqual(neutral)
  })

  it('公司原因只标公司字段，不覆盖未涉及的公司字段', () => {
    expect(
      aiDecisionFieldMatches({
        stage: 'detail',
        decision: { status: 'mismatch', reasonType: 'company' }
      })
    ).toEqual({ ...neutral, companyAllow: false })
  })

  it('通过时不返回公司字段，保留服务端的确定性高亮', () => {
    const result = aiDecisionFieldMatches({
      stage: 'detail',
      decision: { status: 'match' }
    })
    expect('companyAllow' in result).toBe(false)
    expect('companyBlock' in result).toBe(false)
  })
})
