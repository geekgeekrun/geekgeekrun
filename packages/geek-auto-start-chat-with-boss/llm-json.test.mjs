import { describe, expect, it } from 'vitest'
import { parseLlmJson } from './llm-json.mjs'

describe('parseLlmJson', () => {
  it('兼容 ```json 围栏与前后说明', () => {
    expect(parseLlmJson('解释\n```json\n{"match":true}\n```\n完')).toEqual({ match: true })
  })

  it('多个围栏：跳过不可解析的示例，取最终 JSON', () => {
    const content = [
      '示例：```json',
      '{这不是合法 JSON}',
      '```',
      '最终结果：```json',
      '{"match":false,"reason":"城市不符"}',
      '```'
    ].join('\n')
    expect(parseLlmJson(content)).toEqual({ match: false, reason: '城市不符' })
  })

  it('字符串值里的花括号不会被提前截断', () => {
    expect(parseLlmJson('{"response":"用 {大括号} 举例","match":false}')).toEqual({
      response: '用 {大括号} 举例',
      match: false
    })
  })

  it('尾随说明里带花括号时，仍取第一个完整对象', () => {
    expect(parseLlmJson('{"match":true}\n注意：{这不是 JSON}')).toEqual({ match: true })
  })

  it('裸 JSON 前后带文字', () => {
    expect(parseLlmJson('前缀 {"match":false} 后缀')).toEqual({ match: false })
  })

  it('非字符串或没有可解析对象时抛错', () => {
    expect(() => parseLlmJson(null)).toThrow('不是字符串')
    expect(() => parseLlmJson('没有 JSON')).toThrow('没有可解析的 JSON 对象')
  })
})
