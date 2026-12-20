import { describe, it, expect } from 'vitest'
import {
  buildFieldEditMessages,
  normalizeFieldEditResult,
  RESUME_FIELD_EDIT_SYSTEM_TEXT
} from './resume-field-edit.mjs'

describe('resume-field-edit buildFieldEditMessages', () => {
  it('固定动作各自给出对应要求', () => {
    const cases = {
      polish: '润色',
      simplify: '压缩',
      expand: '扩写',
      summarize: '总结'
    }
    for (const [action, keyword] of Object.entries(cases)) {
      const [system, user] = buildFieldEditMessages({
        action,
        fieldLabel: '个人优势',
        text: '熟悉 Vue'
      })
      expect(system.content).toBe(RESUME_FIELD_EDIT_SYSTEM_TEXT)
      expect(user.content).toContain(`字段：个人优势`)
      expect(user.content).toContain(keyword)
      expect(user.content).toContain('原文：\n熟悉 Vue')
    }
  })

  it('AI 编辑使用自定义要求', () => {
    const [, user] = buildFieldEditMessages({
      action: 'custom',
      fieldLabel: '工作描述',
      text: '负责开发',
      instruction: '突出量化成果'
    })
    expect(user.content).toContain('按以下要求改写：突出量化成果')
  })

  it('自定义要求为空时拒绝', () => {
    expect(() =>
      buildFieldEditMessages({
        action: 'custom',
        fieldLabel: '工作描述',
        text: '负责开发',
        instruction: '   '
      })
    ).toThrow('CUSTOM_INSTRUCTION_REQUIRED')
  })

  it('空文本拒绝', () => {
    expect(() =>
      buildFieldEditMessages({ action: 'polish', fieldLabel: '个人优势', text: '   ' })
    ).toThrow('EMPTY_TEXT')
  })

  it('上下文只拼接非空项', () => {
    const [, user] = buildFieldEditMessages({
      action: 'polish',
      fieldLabel: '工作描述',
      text: '负责开发',
      context: { 公司: 'ACME', 职务: '前端', 时间: '' }
    })
    expect(user.content).toContain('背景：公司=ACME；职务=前端')
    expect(user.content).not.toContain('时间=')
  })

  it('未知动作拒绝', () => {
    expect(() =>
      buildFieldEditMessages({ action: 'rewrite', fieldLabel: '个人优势', text: 'x' })
    ).toThrow('UNKNOWN_FIELD_EDIT_ACTION')
  })
})

describe('resume-field-edit normalizeFieldEditResult', () => {
  it('剥掉 json 代码围栏', () => {
    expect(normalizeFieldEditResult('```text\n改写后的内容\n```')).toBe('改写后的内容')
  })

  it('剥掉首尾成对引号', () => {
    expect(normalizeFieldEditResult('“改写后的内容”')).toBe('改写后的内容')
    expect(normalizeFieldEditResult('「改写后的内容」')).toBe('改写后的内容')
  })

  it('剥掉「结果是：」类前缀', () => {
    expect(normalizeFieldEditResult('结果：改写后的内容')).toBe('改写后的内容')
  })

  it('空结果与非法类型按失败处理', () => {
    expect(() => normalizeFieldEditResult('   ')).toThrow('EMPTY_RESULT')
    expect(() => normalizeFieldEditResult(null)).toThrow('EMPTY_RESULT')
  })

  it('正常文本原样返回', () => {
    expect(normalizeFieldEditResult('  - 负责核心模块\n- 性能提升 30%  ')).toBe(
      '- 负责核心模块\n- 性能提升 30%'
    )
  })
})
