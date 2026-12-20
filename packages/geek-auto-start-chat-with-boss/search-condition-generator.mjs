/**
 * 根据职位筛选条件生成「搜索条件」。
 *
 * 搜索条件对应主配置页「搜索条件」卡片的两块内容：
 * - jobSourceList：职位来源列表（expect / recommend / search）
 * - staticCombineRecommendJobFilterConditions：固定组合筛选条件
 *
 * 本模块只负责构造提示词、解析/校验模型输出；模型配置与请求重试由调用方（主进程 IPC）负责。
 * 生成结果始终经过确定性规范化：非法类型/关键词/城市/枚举 code 被丢弃并写入 errors，
 * 不会把模型瞎编的取值原样回填到表单或 boss.json。
 */

import { parseLlmJson } from './llm-json.mjs'
import { BOSS_CITY_NAMES } from './filter-rule-generator.mjs'
import jobFilterConditions from './internal-config/job-filter-conditions-20241002.json' with { type: 'json' }
import industryFilterExemption from './internal-config/job-filter-industry-filter-exemption-20241002.json' with { type: 'json' }

export const SEARCH_CONDITION_FILTER_CONTEXT_KEYS = Object.freeze([
  'expectCityList',
  'expectWorkExpList',
  'expectSalaryTypeList',
  'expectSalaryCalculateWay',
  'expectSalaryLow',
  'expectSalaryHigh',
  'expectSalaryMonthYuanLow',
  'expectSalaryMonthYuanHigh',
  'expectSalaryWeekYuanLow',
  'expectSalaryWeekYuanHigh',
  'expectSalaryDayYuanLow',
  'expectSalaryDayYuanHigh',
  'expectSalaryHourYuanLow',
  'expectSalaryHourYuanHigh',
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr',
  'jobDetailRegExpMatchLogic',
  'blockCompanyNameRegExpStr',
  'expectCompanies',
  'markAsNotActiveSelectedTimeRange',
  'jobFilterMatchType',
  'jobFilterLlmPrompt'
])

const SEARCH_SOURCE_TYPES = Object.freeze(['expect', 'recommend', 'search'])
const MISSING_SOURCE_FILL_ORDER = Object.freeze(['recommend', 'expect', 'search'])
const MAX_SEARCH_KEYWORDS = 20
const MAX_STATIC_CONDITIONS = 50
const STATIC_CONDITION_FIELDS = Object.freeze([
  'city',
  'salary',
  'experience',
  'degree',
  'industry',
  'scale'
])
const FIELD_LABELS = Object.freeze({
  city: '城市',
  salary: '薪资',
  experience: '工作经验',
  degree: '学历',
  industry: '行业',
  scale: '公司规模'
})

const BOSS_CITY_NAME_SET = new Set(BOSS_CITY_NAMES)
const SALARY_CODE_SET = new Set(
  jobFilterConditions.salaryList.filter((it) => it.code !== 0).map((it) => Number(it.code))
)
const EXPERIENCE_CODE_SET = new Set(
  jobFilterConditions.experienceList.filter((it) => it.code !== 0).map((it) => Number(it.code))
)
const DEGREE_CODE_SET = new Set(
  jobFilterConditions.degreeList.filter((it) => it.code !== 0).map((it) => Number(it.code))
)
const SCALE_CODE_SET = new Set(
  jobFilterConditions.scaleList.filter((it) => it.code !== 0).map((it) => Number(it.code))
)
const INDUSTRY_CODE_SET = new Set(
  industryFilterExemption.flatMap((group) =>
    (group.subLevelModelList ?? []).map((it) => Number(it.code))
  )
)
const STATIC_CODE_SETS = Object.freeze({
  salary: SALARY_CODE_SET,
  experience: EXPERIENCE_CODE_SET,
  degree: DEGREE_CODE_SET,
  industry: INDUSTRY_CODE_SET,
  scale: SCALE_CODE_SET
})

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 只把筛选相关字段交给模型；去掉职位来源/遍历方式等搜索条件自身字段。 */
export function pickSearchConditionFilterContext(form) {
  const source = isPlainObject(form) ? form : {}
  const context = {}
  for (const key of SEARCH_CONDITION_FILTER_CONTEXT_KEYS) {
    if (Object.hasOwn(source, key) && source[key] !== undefined) {
      context[key] = source[key]
    }
  }
  return context
}

function formatCodeCatalog(list) {
  return list
    .filter((it) => Number(it.code) !== 0)
    .map((it) => `${it.code}=${it.name}`)
    .join('、')
}

const SALARY_CATALOG_TEXT = formatCodeCatalog(jobFilterConditions.salaryList)
const EXPERIENCE_CATALOG_TEXT = formatCodeCatalog(jobFilterConditions.experienceList)
const DEGREE_CATALOG_TEXT = formatCodeCatalog(jobFilterConditions.degreeList)
const SCALE_CATALOG_TEXT = formatCodeCatalog(jobFilterConditions.scaleList)
const INDUSTRY_CATALOG_TEXT = industryFilterExemption
  .map((group) => {
    const children = (group.subLevelModelList ?? [])
      .map((it) => `${it.code}=${it.name}`)
      .join('、')
    return `${group.name}：${children}`
  })
  .join('；')

export const SEARCH_CONDITION_GENERATION_SYSTEM_PROMPT = [
  '你是求职搜索条件配置助手。用户已经设置了职位筛选条件，请据此生成 BOSS直聘的「搜索条件」。',
  '只输出一个 JSON 对象，不要输出解释、Markdown 以外的文字。JSON 结构固定为：',
  '{"jobSourceList":[{"type":"expect","enabled":true},{"type":"search","enabled":true,"children":[{"type":"search-kw","enabled":true,"keyword":"..."}]},{"type":"recommend","enabled":false}],"staticCombineRecommendJobFilterConditions":[{},{"city":"杭州","salary":406,"experience":105,"degree":203,"scale":null,"industry":null}],"combineRecommendJobFilterType":2}',
  '',
  'jobSourceList 规则：',
  '- 只允许 expect（根据设置的求职期望推荐的职位）、recommend（推荐列表中的职位）、search（通过搜索找到的职位）三种 type，各至多一条，不要编造其它 type。',
  '- search 启用时 children 至少有一个非空关键词；关键词从筛选条件里的职位方向、职位名称/类型/描述正则中提炼，给 3-8 个具体、可实际搜索的职位关键词（例如“前端开发”“Java”“产品经理”），不要用“高薪”“远程”这类泛词，不要重复，不要输出空关键词。',
  '- 用户期望的职位方向明确时应启用 search；expect 通常也应启用；recommend 只在用户希望看推荐流时启用。至少启用一个来源。',
  '- 数组顺序建议 expect、search、recommend。',
  '',
  'staticCombineRecommendJobFilterConditions 规则：',
  '- 第一条必须是全空的空条件 {}（city、salary、experience、degree、industry、scale 全为空或省略），表示不额外限制职位；空条件只保留第一条。',
  '- 第一条之后的条目根据用户设置的其它筛选条件组合生成：把对应的薪资、工作经验、学历、公司规模、行业等 code 填进去；用户没有设置任何可用筛选条件时，只返回第一条空条件。',
  '- 每项只允许 city、salary、experience、degree、industry、scale 六个字段，不需要的字段可省略或写 null。',
  '- city 必须是城市名（去掉“市”字后缀），并来自用户设置的期望城市；用户设置了多个期望城市时，每个城市至少要有一条对应条件，并把可对应的薪资/经验/学历等条件带入每一行，不要遗漏任何一个城市，也不要编造用户没选的城市。',
  `- 薪资 salary 可用 code：${SALARY_CATALOG_TEXT}。根据用户期望薪资区间选择最接近的档位。`,
  `- 工作经验 experience 可用 code：${EXPERIENCE_CATALOG_TEXT}。`,
  `- 学历 degree 可用 code：${DEGREE_CATALOG_TEXT}。`,
  `- 公司规模 scale 可用 code：${SCALE_CATALOG_TEXT}。`,
  `- 公司行业 industry 可用 code（不确定就省略，不要猜）：${INDUSTRY_CATALOG_TEXT}。`,
  '- 不要输出 cityList / salaryList 这类数组字段；相同条件只保留一条。',
  '',
  'combineRecommendJobFilterType 固定写 2（使用固定组合条件进行遍历）。'
].join('\n')

export function buildSearchConditionGenerationMessages(filterForm) {
  return [
    { role: 'system', content: SEARCH_CONDITION_GENERATION_SYSTEM_PROMPT },
    {
      role: 'user',
      content: JSON.stringify({
        筛选条件: pickSearchConditionFilterContext(filterForm)
      })
    }
  ]
}

function resolveCityName(raw) {
  if (BOSS_CITY_NAME_SET.has(raw)) return raw
  if (raw.endsWith('市') && BOSS_CITY_NAME_SET.has(raw.slice(0, -1))) {
    return raw.slice(0, -1)
  }
  return null
}

function normalizeJobSourceList(value, errors) {
  const input = Array.isArray(value) ? value : []
  const result = []
  const seenTypes = new Set()

  for (const item of input) {
    if (!isPlainObject(item)) {
      errors.push('职位来源条目不是对象，已忽略')
      continue
    }
    const type = typeof item.type === 'string' ? item.type.trim() : ''
    if (!SEARCH_SOURCE_TYPES.includes(type)) {
      if (type) errors.push(`未知职位来源类型“${type}”，已忽略`)
      continue
    }
    if (seenTypes.has(type)) {
      errors.push(`职位来源“${type}”重复，已忽略`)
      continue
    }
    seenTypes.add(type)

    let enabled = item.enabled === true
    const next = { type, enabled }
    if (type === 'search') {
      const children = []
      const seenKeywords = new Set()
      const rawChildren = Array.isArray(item.children) ? item.children : []
      for (const child of rawChildren) {
        const keyword =
          isPlainObject(child) && typeof child.keyword === 'string' ? child.keyword.trim() : ''
        if (!keyword) continue
        if (seenKeywords.has(keyword)) {
          errors.push(`搜索关键词“${keyword}”重复，已忽略`)
          continue
        }
        if (children.length >= MAX_SEARCH_KEYWORDS) {
          errors.push(`搜索关键词超过 ${MAX_SEARCH_KEYWORDS} 个，多余项已忽略`)
          break
        }
        seenKeywords.add(keyword)
        children.push({ type: 'search-kw', enabled: true, keyword })
      }
      if (enabled && !children.length) {
        errors.push('启用的搜索来源没有有效关键词，已改为禁用')
        enabled = false
      }
      next.enabled = enabled
      next.children = children
    }
    result.push(next)
  }

  for (const type of MISSING_SOURCE_FILL_ORDER) {
    if (seenTypes.has(type)) continue
    const item = { type, enabled: false }
    if (type === 'search') item.children = []
    result.push(item)
  }

  if (!result.some((it) => it.enabled)) {
    const expectItem = result.find((it) => it.type === 'expect')
    if (expectItem) {
      expectItem.enabled = true
      errors.push('没有启用任何职位来源，已启用「根据设置的求职期望推荐的职位」')
    }
  }
  return result
}

function createEmptyStaticCondition() {
  const row = {}
  for (const field of STATIC_CONDITION_FIELDS) row[field] = null
  return row
}

function isEmptyStaticCondition(row) {
  return STATIC_CONDITION_FIELDS.every((field) => row[field] === null)
}

function pickExpectedCities(filterForm) {
  const source = isPlainObject(filterForm) ? filterForm : {}
  const rawList = Array.isArray(source.expectCityList) ? source.expectCityList : []
  const cities = []
  const seen = new Set()
  for (const item of rawList) {
    if (typeof item !== 'string') continue
    const raw = item.trim()
    if (!raw) continue
    const city = resolveCityName(raw)
    if (!city || seen.has(city)) continue
    seen.add(city)
    cities.push(city)
  }
  return cities
}

function normalizeStaticConditions(value, errors, expectedCities = []) {
  if (!Array.isArray(value)) value = []
  const expectedCitySet = new Set(expectedCities)
  const nonEmpty = []
  const seen = new Set()

  for (let index = 0; index < value.length; index += 1) {
    const row = value[index]
    if (!isPlainObject(row)) {
      errors.push(`第 ${index + 1} 条组合条件不是对象，已忽略`)
      continue
    }
    if (nonEmpty.length >= MAX_STATIC_CONDITIONS - 1) {
      errors.push(`固定组合条件超过 ${MAX_STATIC_CONDITIONS} 条，多余项已忽略`)
      break
    }
    const normalized = createEmptyStaticCondition()

    if (row.city !== undefined && row.city !== null && String(row.city).trim() !== '') {
      const raw = String(row.city).trim()
      const city = resolveCityName(raw)
      if (!city) {
        errors.push(`城市“${raw}”不在 BOSS 城市目录中，已忽略`)
      } else if (expectedCitySet.size && !expectedCitySet.has(city)) {
        errors.push(`城市“${raw}”不在用户设置的期望城市中，已忽略`)
      } else {
        normalized.city = city
      }
    }

    for (const field of ['salary', 'experience', 'degree', 'industry', 'scale']) {
      const raw = row[field]
      if (raw === undefined || raw === null || raw === '') continue
      const number = Number(raw)
      if (Number.isInteger(number) && STATIC_CODE_SETS[field].has(number)) {
        normalized[field] = number
      } else {
        errors.push(
          `组合条件「${FIELD_LABELS[field]}」的值“${String(raw)}”不是有效 code，已忽略`
        )
      }
    }

    // 全部为空的条件行统一收敛到第一条空条件，不重复保留在其它位置。
    if (isEmptyStaticCondition(normalized)) continue
    const key = JSON.stringify(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    nonEmpty.push(normalized)
  }

  // 每个用户设置的期望城市至少对应一条条件；模型漏掉的城市补一条仅含该城市的条件。
  const presentCities = new Set(nonEmpty.map((row) => row.city).filter(Boolean))
  for (const city of expectedCities) {
    if (presentCities.has(city)) continue
    if (nonEmpty.length >= MAX_STATIC_CONDITIONS - 1) {
      errors.push(`固定组合条件超过 ${MAX_STATIC_CONDITIONS} 条，城市“${city}”未补齐`)
      continue
    }
    const row = createEmptyStaticCondition()
    row.city = city
    const key = JSON.stringify(row)
    if (seen.has(key)) continue
    seen.add(key)
    nonEmpty.push(row)
    presentCities.add(city)
  }

  return [createEmptyStaticCondition(), ...nonEmpty]
}

/**
 * 把模型返回的搜索条件规范化为可回填的结果。
 * options.filterForm 用于读取用户设置的期望城市（expectCityList），确保每个城市至少一条。
 * 返回的 errors 列出被丢弃/修正的项，便于界面提示；不影响已保留的合法结果。
 */
export function normalizeSearchConditionsResult(payload, options = {}) {
  if (!isPlainObject(payload)) throw new Error('SEARCH_CONDITIONS_PAYLOAD_NOT_OBJECT')
  const errors = []
  const expectedCities = pickExpectedCities(options?.filterForm)
  const jobSourceList = normalizeJobSourceList(payload.jobSourceList, errors)
  const staticCombineRecommendJobFilterConditions = normalizeStaticConditions(
    payload.staticCombineRecommendJobFilterConditions,
    errors,
    expectedCities
  )
  return {
    jobSourceList,
    staticCombineRecommendJobFilterConditions,
    combineRecommendJobFilterType: 2,
    errors
  }
}

export function parseAndNormalizeSearchConditions(content, options = {}) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('EMPTY_SEARCH_CONDITION_RESPONSE')
  }
  let payload
  try {
    payload = parseLlmJson(content)
  } catch {
    throw new Error('SEARCH_CONDITION_RESPONSE_NOT_JSON')
  }
  return normalizeSearchConditionsResult(payload, options)
}

export function describeSearchConditionErrors(errors) {
  if (!Array.isArray(errors) || !errors.length) return ''
  return errors.length > 3
    ? `${errors.slice(0, 3).join('；')} 等 ${errors.length} 项`
    : errors.join('；')
}
