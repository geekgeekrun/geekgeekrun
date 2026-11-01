/**
 * 从模型最终回答里抠出 JSON 对象。
 *
 * 推理模型的 `content` 仍应只包含最终回答（思考过程在 `reasoning_content`），
 * 但包装方式更自由：可能带前后说明、多个 ```json 围栏，或先给示例再给结果。
 * 这里先试所有围栏，再在全文里按花括号配对查找第一个可解析的完整对象。
 */
export function parseLlmJson(content) {
  if (typeof content !== 'string') {
    throw new Error('模型返回内容不是字符串')
  }
  const sources = []
  const fencePattern = /```(?:json)?\s*([\s\S]*?)```/gi
  let match
  while ((match = fencePattern.exec(content))) {
    sources.push(match[1])
  }
  sources.push(content)

  for (const source of sources) {
    const parsed = findFirstJsonObject(source)
    if (parsed !== undefined) return parsed
  }
  throw new Error('模型返回中没有可解析的 JSON 对象')
}

function findFirstJsonObject(text) {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    const raw = extractBalancedObject(text, start)
    if (!raw) continue
    try {
      return JSON.parse(raw)
    } catch {
      // 这个 { 不是合法对象，继续试后面的起点
    }
  }
  return undefined
}

/** 从 start 的 `{` 开始做括号配对；跳过字符串与转义，避免被值里的括号骗到。 */
function extractBalancedObject(text, start) {
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        inString = false
      }
      continue
    }
    if (char === '"') {
      inString = true
    } else if (char === '{') {
      depth += 1
    } else if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
  }
  return null
}
