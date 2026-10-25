/**
 * Prompt → 正则/字符串规则。
 *
 * 只负责构造提示词、解析/校验模型输出；请求重试与模型配置由调用方负责。
 * 所有正则字段在写入表单前都会 `new RegExp` 编译校验，非法值会被丢弃并回报错误，
 * 调用方必须保持原表单不变。
 */

export const RULE_FIELD_LABELS = {
  expectJobNameRegExpStr: '职位名称正则',
  expectJobTypeRegExpStr: '职位类型/分类正则',
  expectJobDescRegExpStr: '职位描述正则',
  blockCompanyNameRegExpStr: '屏蔽公司正则',
  expectCityList: '期望城市',
  expectWorkExpList: '工作经验',
  expectSalaryLow: '薪资下限（K）',
  expectSalaryHigh: '薪资上限（K）'
}

const REGEX_FIELDS = new Set([
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr',
  'blockCompanyNameRegExpStr'
])
const ARRAY_FIELDS = new Set(['expectCityList', 'expectWorkExpList'])
const NUMBER_FIELDS = new Set(['expectSalaryLow', 'expectSalaryHigh'])

export function buildRuleGenerationMessages(prompt) {
  return [
    {
      role: 'system',
      content:
        '你是职位筛选规则生成器。根据用户的自然语言要求，只输出严格 JSON 对象，' +
        '不要 Markdown，不要解释。只允许这些键：expectJobNameRegExpStr、' +
        'expectJobTypeRegExpStr、expectJobDescRegExpStr、blockCompanyNameRegExpStr、' +
        'expectCityList、expectWorkExpList、expectSalaryLow、expectSalaryHigh。' +
        '正则字段输出不带斜杠的正则字符串；数组字段输出字符串数组；薪资字段输出数字（K）。' +
        '无法确定的字段直接省略，不要编造。'
    },
    {
      role: 'user',
      content: JSON.stringify({ 用户要求: String(prompt ?? '') })
    }
  ]
}

export function parseRuleGenerationJson(content) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('EMPTY_RULE_RESPONSE')
  }
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = (fenced ? fenced[1] : content).trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('RULE_RESPONSE_NOT_JSON')
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    throw new Error('RULE_RESPONSE_NOT_JSON')
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @returns {{ fields: Record<string, unknown>, errors: string[] }}
 */
export function normalizeRuleGenerationResult(payload) {
  if (!isPlainObject(payload)) throw new Error('RULE_PAYLOAD_NOT_OBJECT')
  const fields = {}
  const errors = []

  for (const [key, value] of Object.entries(payload)) {
    if (!(key in RULE_FIELD_LABELS)) continue
    if (value === null || value === undefined) continue

    if (REGEX_FIELDS.has(key)) {
      if (typeof value !== 'string') {
        errors.push(`${RULE_FIELD_LABELS[key]}不是字符串`)
        continue
      }
      const pattern = value.trim()
      if (!pattern) continue
      try {
        new RegExp(pattern, 'im')
      } catch (err) {
        errors.push(`${RULE_FIELD_LABELS[key]}不是合法正则：${err?.message ?? err}`)
        continue
      }
      fields[key] = pattern
      continue
    }

    if (ARRAY_FIELDS.has(key)) {
      if (!Array.isArray(value) || !value.every((it) => typeof it === 'string')) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是字符串数组`)
        continue
      }
      const list = value.map((it) => it.trim()).filter(Boolean)
      if (list.length) fields[key] = list
      continue
    }

    if (NUMBER_FIELDS.has(key)) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是正数`)
        continue
      }
      fields[key] = number
    }
  }

  return { fields, errors }
}

/** 预览：把字段值转成可读文本，供 UI 展示。 */
export function describeRuleFields(fields = {}) {
  return Object.entries(fields).map(([key, value]) => ({
    key,
    label: RULE_FIELD_LABELS[key] ?? key,
    value: Array.isArray(value) ? value.join('、') : String(value)
  }))
}
