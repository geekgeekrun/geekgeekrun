/**
 * Prompt → 正则/字符串规则。
 *
 * 只负责构造提示词、解析/校验模型输出；请求重试与模型配置由调用方负责。
 * 生成结果始终包含完整字段集合：模型漏掉的字段用表单默认值补齐，UI 应用时
 * 会把这些选项显式重置，而不是保留旧值。
 *
 * 职位类型字段是唯一不按“自由正则”处理的字段：BOSS 职位类型是固定枚举，
 * 模型只能从 `boss-position-types.mjs` 的目录里挑名称，最终正则由枚举名称
 * 确定性地拼出来（一级/二级名称会展开为它下面的全部子类型）。
 */

import {
  buildBossJobTypeCatalogText,
  buildJobTypeRegExpFromNames,
  collectBossPositionTypeNames,
  findBossPositionTypeNodesByName
} from './boss-position-types.mjs'

export const RULE_FIELD_DEFAULTS = Object.freeze({
  expectCompanies: '',
  blockCompanyNameRegExpStr: '',
  expectCityList: [],
  expectSalaryLow: null,
  expectSalaryHigh: null,
  expectSalaryCalculateWay: 1,
  expectWorkExpList: [],
  jobDetailRegExpMatchLogic: 1,
  expectJobNameRegExpStr: '',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  markAsNotActiveSelectedTimeRange: 7
})

/** 与配置页活跃度滑块一致：下标即 markAsNotActiveSelectedTimeRange。 */
export const ACTIVE_TIME_RANGE_LABELS = [
  '不筛选',
  '半年前活跃',
  '近半年活跃',
  '5月内活跃',
  '4月内活跃',
  '3月内活跃',
  '2月内活跃',
  '本月活跃',
  '2周内活跃',
  '本周活跃',
  '3日内活跃'
]

export const RULE_FIELD_LABELS = {
  expectCompanies: '期望投递公司',
  blockCompanyNameRegExpStr: '不希望投递公司正则',
  expectCityList: '工作地',
  expectSalaryLow: '薪资下限（K）',
  expectSalaryHigh: '薪资上限（K）',
  expectSalaryCalculateWay: '薪资计算方式',
  expectWorkExpList: '工作经验',
  jobDetailRegExpMatchLogic: '职位详情正则匹配逻辑',
  expectJobNameRegExpStr: '职位名称正则',
  expectJobTypeRegExpStr: '职位类型/分类正则',
  expectJobDescRegExpStr: '职位描述正则',
  markAsNotActiveSelectedTimeRange: '不活跃时间'
}

const RULE_FIELD_KEYS = Object.keys(RULE_FIELD_LABELS)
const REGEX_FIELDS = new Set([
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr',
  'blockCompanyNameRegExpStr'
])
const ARRAY_FIELDS = new Set(['expectCityList', 'expectWorkExpList'])
const NUMBER_FIELDS = new Set(['expectSalaryLow', 'expectSalaryHigh'])

function defaultFields() {
  return {
    ...RULE_FIELD_DEFAULTS,
    expectCityList: [...RULE_FIELD_DEFAULTS.expectCityList],
    expectWorkExpList: [...RULE_FIELD_DEFAULTS.expectWorkExpList]
  }
}

function normalizeCompanyList(value) {
  if (Array.isArray(value)) {
    return value
      .filter((it) => typeof it === 'string')
      .map((it) => it.trim())
      .filter(Boolean)
      .join(',')
  }
  if (typeof value === 'string') {
    return value
      .split(/[,，\n]/)
      .map((it) => it.trim())
      .filter(Boolean)
      .join(',')
  }
  return null
}

/** 模型提示词里的职位类型目录；模块加载时算一次。 */
const BOSS_JOB_TYPE_CATALOG_TEXT = buildBossJobTypeCatalogText()

const JOB_TYPE_ESCAPE_RE = /\\([.*+?^${}()|[\]\\/])/g
const JOB_TYPE_GROUP_WRAPPERS = [/^\(\?:([\s\S]*)\)$/, /^\(([\s\S]*)\)$/]

/** 去掉锚点/词边界/外层分组，并还原 `C\+\+`、`Node\.js` 这类转义。 */
function stripJobTypeAlternative(value) {
  let text = String(value ?? '').trim()
  if (text.startsWith('^')) text = text.slice(1)
  if (text.endsWith('$')) text = text.slice(0, -1)
  text = text.replace(/\\b/g, '')
  for (let i = 0; i < 2; i += 1) {
    let matched = false
    for (const wrapper of JOB_TYPE_GROUP_WRAPPERS) {
      const result = text.match(wrapper)
      if (result) {
        text = result[1].trim()
        matched = true
        break
      }
    }
    if (!matched) break
  }
  return text.replace(JOB_TYPE_ESCAPE_RE, '$1').trim()
}

/** 按顶层 `|` 切分，跳过字符类与括号内部的 `|`。 */
function splitTopLevelAlternatives(value) {
  const text = String(value ?? '')
  const parts = []
  let current = ''
  let depth = 0
  let inCharacterClass = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '\\') {
      current += char
      if (i + 1 < text.length) {
        current += text[i + 1]
        i += 1
      }
      continue
    }
    if (inCharacterClass) {
      current += char
      if (char === ']') inCharacterClass = false
      continue
    }
    if (char === '[') {
      inCharacterClass = true
      current += char
      continue
    }
    if (char === '(') {
      depth += 1
      current += char
      continue
    }
    if (char === ')') {
      depth -= 1
      current += char
      continue
    }
    if (char === '|' && depth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

/**
 * 把模型给的正则拆成“职位类型名称”候选。
 * 支持 `Java|Python`、`^(?:Java|Python)$`、`后端开发`、`C\+\+`、`Java、Python`。
 */
function expandJobTypeAlternatives(value) {
  const source = String(value ?? '')
  // 枚举名称里没有顿号/逗号，统一当作分隔符，兼容模型混用 `|`、`、`、`,` 的写法。
  const normalized = source.replace(/[、,，]/g, '|')
  const result = []
  const visit = (chunk) => {
    for (const part of splitTopLevelAlternatives(chunk)) {
      const stripped = stripJobTypeAlternative(part)
      if (!stripped) continue
      if (stripped.includes('|') || /[、,，]/.test(stripped)) {
        const nested = stripped.includes('|') ? stripped : stripped.replace(/[、,，]/g, '|')
        const nestedParts = splitTopLevelAlternatives(nested)
        if (nestedParts.length > 1) {
          for (const nestedPart of nestedParts) visit(nestedPart)
          continue
        }
      }
      result.push(stripped)
    }
  }
  visit(normalized)
  return result
}

/**
 * 把模型返回的职位类型正则收敛到 BOSS 官方枚举：
 * - 每个候选必须是枚举里的 name（不区分大小写）；
 * - 一级/二级名称会展开为它下面所有层级的子类型；
 * - 无法识别的名称被忽略并记入 errors，最终正则由枚举名称重新拼装。
 *
 * @returns {{ pattern: string, names: string[], errors: string[] }}
 */
export function normalizeJobTypeRegExpValue(value) {
  if (Array.isArray(value)) value = value.join('|')
  if (typeof value !== 'string') {
    return { pattern: '', names: [], errors: ['职位类型正则必须是字符串，已重置默认值'] }
  }
  const source = value.trim()
  if (!source) return { pattern: '', names: [], errors: [] }

  const names = []
  const seen = new Set()
  const errors = []
  for (const alternative of expandJobTypeAlternatives(source)) {
    const nodes = findBossPositionTypeNodesByName(alternative)
    if (!nodes.length) {
      errors.push(`职位类型“${alternative}”不在 BOSS 职位类型枚举中，已忽略`)
      continue
    }
    for (const node of nodes) {
      for (const name of collectBossPositionTypeNames([node])) {
        const key = name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        names.push(name)
      }
    }
  }

  if (!names.length) {
    return {
      pattern: '',
      names: [],
      errors: errors.length ? errors : ['没有匹配到 BOSS 职位类型，已重置默认值']
    }
  }
  return { pattern: buildJobTypeRegExpFromNames(names), names, errors }
}

export function buildRuleGenerationMessages(prompt) {
  return [
    {
      role: 'system',
      content:
        '你是职位筛选规则生成器。根据用户的自然语言要求，只输出严格 JSON 对象，' +
        '不要 Markdown，不要解释。只允许这些键：expectCompanies、blockCompanyNameRegExpStr、' +
        'expectCityList、expectSalaryLow、expectSalaryHigh、expectSalaryCalculateWay、' +
        'expectWorkExpList、jobDetailRegExpMatchLogic、expectJobNameRegExpStr、' +
        'expectJobTypeRegExpStr、expectJobDescRegExpStr、markAsNotActiveSelectedTimeRange。' +
        'expectCompanies 输出公司名数组（或逗号分隔字符串）；正则字段输出不带斜杠的正则字符串；' +
        'expectCityList/expectWorkExpList 输出字符串数组；薪资字段输出数字（K）。' +
        'expectSalaryCalculateWay：1=月薪，2=年包；jobDetailRegExpMatchLogic：1=全部匹配，2=任一匹配；' +
        'markAsNotActiveSelectedTimeRange 用项目表达：不筛选、半年前活跃、近半年活跃、5月内活跃、' +
        '4月内活跃、3月内活跃、2月内活跃、本月活跃、2周内活跃、本周活跃、3日内活跃（也接受 0-10 数字）。' +
        'expectJobTypeRegExpStr 是固定枚举字段，不能自造正则：只能用下面目录里出现过的名称（不区分层级），' +
        '多个名称用 | 连接；系统会把一级/二级名称展开为它下面的全部子类型。用户没有提到职位类型时省略该字段。' +
        'BOSS 职位类型目录：\n' +
        BOSS_JOB_TYPE_CATALOG_TEXT +
        '\n无法确定的字段直接省略，不要编造；系统会用默认值补齐缺失字段。'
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
 * fields 始终包含完整字段集合；缺失/非法值回落到 RULE_FIELD_DEFAULTS。
 */
export function normalizeRuleGenerationResult(payload) {
  if (!isPlainObject(payload)) throw new Error('RULE_PAYLOAD_NOT_OBJECT')
  const fields = defaultFields()
  const errors = []

  for (const key of RULE_FIELD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) continue
    const value = payload[key]
    if (value === null || value === undefined) continue

    if (key === 'expectJobTypeRegExpStr') {
      const normalized = normalizeJobTypeRegExpValue(value)
      fields[key] = normalized.pattern
      errors.push(...normalized.errors)
      continue
    }

    if (REGEX_FIELDS.has(key)) {
      if (typeof value !== 'string') {
        errors.push(`${RULE_FIELD_LABELS[key]}不是字符串，已重置默认值`)
        continue
      }
      const pattern = value.trim()
      if (!pattern) continue
      try {
        new RegExp(pattern, 'im')
        fields[key] = pattern
      } catch (err) {
        errors.push(`${RULE_FIELD_LABELS[key]}不是合法正则，已重置默认值：${err?.message ?? err}`)
      }
      continue
    }

    if (key === 'expectCompanies') {
      const normalized = normalizeCompanyList(value)
      if (normalized === null) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是字符串数组或逗号分隔字符串，已重置默认值`)
        continue
      }
      fields[key] = normalized
      continue
    }

    if (ARRAY_FIELDS.has(key)) {
      if (!Array.isArray(value) || !value.every((it) => typeof it === 'string')) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是字符串数组，已重置默认值`)
        continue
      }
      fields[key] = value.map((it) => it.trim()).filter(Boolean)
      continue
    }

    if (NUMBER_FIELDS.has(key)) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是正数，已重置默认值`)
        continue
      }
      fields[key] = number
      continue
    }

    if (key === 'expectSalaryCalculateWay') {
      const number = Number(value)
      if (number !== 1 && number !== 2) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是 1（月薪）或 2（年包），已重置默认值`)
        continue
      }
      fields[key] = number
      continue
    }

    if (key === 'jobDetailRegExpMatchLogic') {
      const number = Number(value)
      if (number !== 1 && number !== 2) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是 1（全部匹配）或 2（任一匹配），已重置默认值`)
        continue
      }
      fields[key] = number
      continue
    }

    if (key === 'markAsNotActiveSelectedTimeRange') {
      const numeric = Number(value)
      let index = null
      if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 10) {
        index = numeric
      } else if (typeof value === 'string') {
        const found = ACTIVE_TIME_RANGE_LABELS.indexOf(value.trim())
        if (found >= 0) index = found
      }
      if (index === null) {
        errors.push(
          `${RULE_FIELD_LABELS[key]}必须是项目表达之一（不筛选/半年前活跃/…/3日内活跃），已重置默认值`
        )
        continue
      }
      fields[key] = index
    }
  }

  return { fields, errors }
}

/** 预览：把完整字段值转成可读文本，供 UI 展示。 */
export function describeRuleFields(fields = {}) {
  return Object.entries(fields).map(([key, value]) => {
    let display
    if (value === null || value === undefined || value === '') {
      display = '未设置'
    } else if (Array.isArray(value)) {
      display = value.length ? value.join('、') : '未设置'
    } else if (key === 'expectSalaryCalculateWay') {
      display = Number(value) === 2 ? '年包' : '月薪'
    } else if (key === 'jobDetailRegExpMatchLogic') {
      display = Number(value) === 2 ? '任一匹配' : '全部匹配'
    } else if (key === 'markAsNotActiveSelectedTimeRange') {
      display = ACTIVE_TIME_RANGE_LABELS[Number(value)] ?? String(value)
    } else {
      display = String(value)
    }
    return { key, label: RULE_FIELD_LABELS[key] ?? key, value: display }
  })
}
