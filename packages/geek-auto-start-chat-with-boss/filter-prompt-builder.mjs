/**
 * 从正则表单 / 向导条件生成 Prompt 草稿。
 *
 * 这里是**纯函数**：不读配置、不写配置、不调用模型。界面只负责把表单传进来，
 * 用户确认后再回填。LLM 润色是另一层（`buildPromptPolishMessages`），
 * 它的输入始终是这里的本地草稿，避免模型增删条件。
 */

import {
  findBossPositionTypeNodesByName,
  findCommonBossPositionTypeAncestorName
} from './boss-position-types.mjs'
import { activeDescList } from './constant.mjs'
import {
  getNotSuitScopeOption,
  getNotSuitStrategyOption,
  isMarkStrategy,
  normalizeNotSuitConfig,
  pickNotSuitConfig
} from './not-suit-strategy-options.mjs'
import { normalizeAllowedSalaryTypes } from './salary-filter.mjs'

const SALARY_CALCULATE_LABELS = {
  1: '月薪',
  2: '年包'
}

const MATCH_LOGIC_LABELS = {
  1: '全部匹配',
  2: '任一匹配'
}

function asArray(value) {
  if (Array.isArray(value)) return value.filter((it) => typeof it === 'string' && it.trim())
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,，\n]/)
      .map((it) => it.trim())
      .filter(Boolean)
  }
  return []
}

function compact(values) {
  return [...new Set(values.map((it) => String(it).trim()).filter(Boolean))]
}

/**
 * 公司描述会作为编号列表里的一行被渲染，换行会把后续文字顶出列表结构。
 * 输入框保留多行（更好读），只在这里折叠；连续换行合并成一个「；」。
 */
export function normalizeCompanyDescription(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  return text
    .replace(/[ \t]*\n+[ \t]*/g, '；')
    .replace(/；{2,}/g, '；')
    .trim()
}

function toNumberText(value) {
  if (value === null || value === undefined || value === '') return ''
  const number = Number(value)
  return Number.isFinite(number) ? String(number) : ''
}

/**
 * 薪资描述。单位随计算方式变：月薪是 K（千元），年包（总包）是万元——
 * 与配置页一致（月薪 k、总包 W）。此前年包也写成 K，会让 AI 把 30 万读成 30K。
 */
export function formatSalaryText(low, high, calculateWay) {
  const label = SALARY_CALCULATE_LABELS[calculateWay] ?? '月薪'
  const unit = calculateWay === 2 ? '万' : 'K'
  const lowText = toNumberText(low)
  const highText = toNumberText(high)
  if (!lowText && !highText) return ''
  if (lowText && highText) return `${label} ${lowText}${unit}-${highText}${unit}`
  if (lowText) return `${label} ${lowText}${unit}以上`
  return `${label} ${highText}${unit}以下`
}

const SALARY_TYPE_LABELS = {
  1: '月薪 K',
  2: '元/月',
  3: '元/周',
  4: '元/天',
  5: '元/时'
}

const SALARY_TYPE_RANGE_FIELDS = {
  2: { low: 'expectSalaryMonthYuanLow', high: 'expectSalaryMonthYuanHigh', unit: '元/月' },
  3: { low: 'expectSalaryWeekYuanLow', high: 'expectSalaryWeekYuanHigh', unit: '元/周' },
  4: { low: 'expectSalaryDayYuanLow', high: 'expectSalaryDayYuanHigh', unit: '元/天' },
  5: { low: 'expectSalaryHourYuanLow', high: 'expectSalaryHourYuanHigh', unit: '元/时' }
}

function formatYuanSalaryText(low, high, unit) {
  const lowText = toNumberText(low)
  const highText = toNumberText(high)
  if (!lowText && !highText) return ''
  if (lowText && highText) return `${lowText}-${highText}${unit}`
  if (lowText) return `${lowText}${unit}以上`
  return `${highText}${unit}以下`
}

/**
 * 把计薪方式白名单与各类型范围整理成 Prompt 里的一句话。
 *
 * 类型 1 用「月薪 K / 年包」，类型 2-5 用元/月、元/周、元/天、元/时；未勾选的
 * 类型必须被明确写成「不投递」，否则模型会按自己的理解补全。
 */
export function formatSalaryTypesText(form = {}) {
  const hasExplicitTypeList = Array.isArray(form.expectSalaryTypeList)
  const allowed = normalizeAllowedSalaryTypes(form.expectSalaryTypeList)
  const segments = []
  for (const type of allowed) {
    if (type === 1) {
      const text = formatSalaryText(
        form.expectSalaryLow,
        form.expectSalaryHigh,
        form.expectSalaryCalculateWay
      )
      if (text) segments.push(text)
      continue
    }
    const range = SALARY_TYPE_RANGE_FIELDS[type]
    if (!range) continue
    const text = formatYuanSalaryText(form[range.low], form[range.high], range.unit)
    if (text) segments.push(text)
  }
  // 真正的空表单（没有显式白名单、也没有任何范围）不应该因为默认白名单
  // 而生成一条「只投递月薪 K」，否则空态文案永远不会出现。
  if (!hasExplicitTypeList && segments.length === 0) {
    return { allowedText: '', segments: [] }
  }
  const allowedText = allowed.length
    ? allowed.map((type) => SALARY_TYPE_LABELS[type]).join('、')
    : '无（配置无效）'
  return { allowedText, segments }
}

/**
 * 薪资条件的可读句：先说明只投递哪些计薪方式，再单列各方式的范围。
 * 预览与最终 Prompt 共用同一句，避免两处措辞分叉。
 */
export function formatSalaryTypesSentence(form = {}) {
  const info = formatSalaryTypesText(form)
  if (!info.allowedText) return ''
  if (info.allowedText === '无（配置无效）') return '没有选择任何计薪方式（配置无效）'
  return (
    `只投递计薪方式为「${info.allowedText}」的职位` +
    (info.segments.length ? `；薪资范围：${info.segments.join('、')}` : '')
  )
}

function toYears(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

/**
 * 用户自己填的“要找几年经验的职位”。只给下限是“N 年以上”，只给上限是“N 年以内”，
 * 下限为 0 等同没有下限；上下限写反时自动互换。
 */
export function formatWorkExpYearsText(min, max) {
  let low = toYears(min)
  let high = toYears(max)
  if (low !== null && high !== null && low > high) [low, high] = [high, low]
  if (low !== null && high !== null) {
    if (low === high) return high === 0 ? '无经验要求（应届生 / 经验不限）' : `${high} 年`
    return low === 0 ? `${high} 年以内` : `${low}-${high} 年`
  }
  if (high !== null) return `${high} 年以内`
  if (low !== null && low > 0) return `${low} 年以上`
  return ''
}

/**
 * 向导的经验类型：实习 / 应届是独立选项，不能折算成年数区间。
 * 「经验不限」等于不加经验条件，返回空串（调用方据此省略整行）。
 */
const WIZARD_WORK_EXP_KIND_TEXT = {
  intern: '在校生（实习岗位）',
  fresh: '应届生',
  any: '经验不限'
}

export function formatWizardWorkExpText(kind, min, max) {
  // 向导已改成多选：数组里逐项展开，custom 的 0-0 视为无效值直接省略
  if (Array.isArray(kind)) {
    const parts = []
    for (const item of kind) {
      if (item === 'custom') {
        const years = formatWorkExpYearsText(min, max)
        if (years) parts.push(years)
      } else if (WIZARD_WORK_EXP_KIND_TEXT[item]) {
        parts.push(WIZARD_WORK_EXP_KIND_TEXT[item])
      }
    }
    return parts.join('、')
  }
  if (kind === 'none') return ''
  if (kind === 'intern' || kind === 'fresh' || kind === 'any') {
    return WIZARD_WORK_EXP_KIND_TEXT[kind]
  }
  return formatWorkExpYearsText(min, max)
}

/**
 * BOSS 活跃度。`markAsNotActiveSelectedTimeRange` 划一条线：枚举里从最不活跃（半年前活跃）
 * 到这个值（含）的都算不活跃——与配置页拉杆的蓝色高亮区间一致。
 * 用 BOSS 页面上的原文案描述（半年前活跃 … 本月活跃），不用“第 N 档”。
 */
export function formatActiveRangeText(upperBound) {
  const index = Number(upperBound)
  if (!Number.isInteger(index) || index < 1 || index >= activeDescList.length) return ''
  const inactive = index === 1 ? activeDescList[1] : `${activeDescList[1]}～${activeDescList[index]}`
  const nextActive = activeDescList[index + 1]
  return (
    `BOSS 最近活跃时间属于「${inactive}」的视为不活跃，应跳过` +
    (nextActive ? `；至少「${nextActive}」才算活跃` : '')
  )
}

const REGEX_ESCAPE_SEQUENCE_RE = /\\([.*+?^${}()|[\]\\/])/g

function unescapeRegexText(value) {
  return String(value ?? '').replace(REGEX_ESCAPE_SEQUENCE_RE, '$1')
}

/** 只接受不含正则元字符的纯字面量 A|B；带锚点、分组、量词的交给模型理解。 */
function parsePlainAlternatives(pattern) {
  const text = typeof pattern === 'string' ? pattern.trim() : ''
  if (!text || /[.\[\]{}()*+?^$\\]/.test(text)) return null
  const parts = text
    .split('|')
    .map((it) => it.trim())
    .filter(Boolean)
  return parts.length ? parts : null
}

/** 解析 `buildJobTypeRegExpFromNames` 生成的 `^(?:A|B)$`，并要求每个名称都在枚举里。 */
function parseEnumTypeNames(pattern) {
  const text = typeof pattern === 'string' ? pattern.trim() : ''
  const match = text.match(/^\^\(\?:([\s\S]*)\)\$$/)
  if (!match) return null
  const names = match[1]
    .split('|')
    .map((it) => unescapeRegexText(it).trim())
    .filter(Boolean)
  if (!names.length) return null
  return names.every((name) => findBossPositionTypeNodesByName(name).length) ? names : null
}

/** 把简单正则改写成意图；无法确定性改写的保留 `/…/` 原文。 */
function formatRegex(label, pattern, positiveVerb = '包含') {
  const text = typeof pattern === 'string' ? pattern.trim() : ''
  if (!text) return ''
  const alternatives = parsePlainAlternatives(text)
  if (alternatives) return `${label}${positiveVerb}「${alternatives.join('、')}」`
  const negative = text.match(/^\^\(\?!\.\*\(([^()]*)\)\)$/)
  if (negative) {
    const terms = negative[1]
      .split('|')
      .map((it) => unescapeRegexText(it).trim())
      .filter(Boolean)
    if (terms.length) return `${label}不能包含「${terms.join('、')}」`
  }
  return `${label}需匹配 /${text}/`
}

function formatJobTypeClause(pattern) {
  const text = typeof pattern === 'string' ? pattern.trim() : ''
  if (!text) return ''
  const names = parseEnumTypeNames(text)
  return names ? `职位类型包括「${names.join('、')}」` : `职位类型需匹配 /${text}/`
}

function buildJobDetailPromptLines({ name, type, desc } = {}) {
  const typeNames = parseEnumTypeNames(type)
  return {
    direction: typeNames ? findCommonBossPositionTypeAncestorName(typeNames) : '',
    clauses: [
      formatRegex('职位名称', name, '包含'),
      formatJobTypeClause(type),
      formatRegex('职位描述', desc, '需提到')
    ].filter(Boolean)
  }
}

function formatNotSuitLine(label, strategy, scope, enabled) {
  if (!enabled) return ''
  const option = getNotSuitStrategyOption(strategy)
  if (!option) return ''
  if (!isMarkStrategy(Number(strategy))) {
    return `${label}不符合时：${option.shortName}。`
  }
  const scopeOption = getNotSuitScopeOption(scope)
  return `${label}不符合时：${option.shortName}${scopeOption ? `（${scopeOption.shortName}）` : ''}。`
}

/** 所有生成的 Prompt 都以这句开头，要求模型用中文回应。 */
export const PROMPT_PREMISE = '请用中文回应。'

export const EMPTY_PROMPT_DRAFT =
  '当前没有配置任何职位筛选条件。请至少补充城市、薪资、经验、公司或职位关键词后再生成 Prompt。'

/** 向导允许不填任何条件；此时固定产出这句 Prompt。 */
export const WIZARD_EMPTY_PROMPT_DRAFT = `${PROMPT_PREMISE}\n不筛选任何职位，看到就投递`

/**
 * 把表单里的实际值转成结构化条件。
 * @param {object} form
 */
export function normalizeRegexFormToPromptConditions(form = {}) {
  const cities = compact(asArray(form.expectCityList))
  const companies = compact(asArray(form.expectCompanies))
  const workExp = compact(asArray(form.expectWorkExpList))
  const degrees = compact(asArray(form.expectDegreeList))
  const blockCompanies = compact(asArray(form.blockCompanyNameRegExpStr))
  const salaryText = formatSalaryTypesSentence(form)
  const activeRange = formatActiveRangeText(form.markAsNotActiveSelectedTimeRange)

  const jobDetail = buildJobDetailPromptLines({
    name: form.expectJobNameRegExpStr,
    type: form.expectJobTypeRegExpStr,
    desc: form.expectJobDescRegExpStr
  })

  return {
    cities,
    companies,
    workExp,
    degrees,
    blockCompanies,
    salaryText,
    activeRange,
    regexLines: jobDetail.clauses,
    jobDirection: jobDetail.direction,
    matchLogic: form.jobDetailRegExpMatchLogic,
    notSuit: pickNotSuitConfig(form)
  }
}

/**
 * 把向导的结构化条件转成同一套条件形状。
 * 向导的字段名与表单不同，但最终 Prompt 由同一个渲染器产出。
 */
export function normalizeWizardToPromptConditions(conditions = {}) {
  const salaryText = formatSalaryTypesSentence({
    // 向导允许完全不限制薪资：空数组表示“没填”，而不是配置页那种无效空选
    expectSalaryTypeList:
      Array.isArray(conditions.salaryTypeList) && conditions.salaryTypeList.length
        ? conditions.salaryTypeList
        : undefined,
    expectSalaryLow: conditions.salaryLow,
    expectSalaryHigh: conditions.salaryHigh,
    expectSalaryCalculateWay: conditions.salaryCalculateWay,
    expectSalaryMonthYuanLow: conditions.salaryMonthYuanLow,
    expectSalaryMonthYuanHigh: conditions.salaryMonthYuanHigh,
    expectSalaryWeekYuanLow: conditions.salaryWeekYuanLow,
    expectSalaryWeekYuanHigh: conditions.salaryWeekYuanHigh,
    expectSalaryDayYuanLow: conditions.salaryDayYuanLow,
    expectSalaryDayYuanHigh: conditions.salaryDayYuanHigh,
    expectSalaryHourYuanLow: conditions.salaryHourYuanLow,
    expectSalaryHourYuanHigh: conditions.salaryHourYuanHigh
  })
  const jobDetail = buildJobDetailPromptLines({
    name: conditions.jobNameRegExp,
    type: conditions.jobTypeRegExp,
    desc: conditions.jobDescRegExp
  })

  return {
    cities: compact(asArray(conditions.cities ?? conditions.expectCityList)),
    companies: compact(asArray(conditions.companies ?? conditions.expectCompanies)),
    workExp: compact(asArray(conditions.workExp ?? conditions.expectWorkExpList)),
    degrees: compact(asArray(conditions.degrees ?? conditions.expectDegreeList)),
    workExpYearsText: formatWizardWorkExpText(
      conditions.workExpKinds ?? conditions.workExpKind,
      conditions.workExpYears?.min ?? conditions.workExpMin,
      conditions.workExpYears?.max ?? conditions.workExpMax
    ),
    companyDescription: normalizeCompanyDescription(conditions.companyDescription),
    keywords: compact(asArray(conditions.keywords)),
    blockCompanies: compact(
      asArray(conditions.blockCompanies ?? conditions.blockCompanyNameRegExpStr)
    ),
    salaryText,
    activeRange: formatActiveRangeText(conditions.activeRange),
    regexLines: jobDetail.clauses,
    jobDirection: jobDetail.direction,
    matchLogic: conditions.jobDetailRegExpMatchLogic,
    notSuit: normalizeNotSuitConfig(
      conditions.notSuit ?? {
        jobNotMatchStrategy: conditions.jobNotMatchStrategy ?? conditions.markNotSuitStrategy
      }
    )
  }
}

/** 把结构化条件渲染成中文 Prompt；空条件返回明确的空态文案。 */
export function renderPromptFromConditions(conditions = {}) {
  const lines = []

  if (conditions.cities?.length) {
    lines.push(`工作城市：${conditions.cities.join('、')}。`)
  }
  if (conditions.salaryText) {
    lines.push(`薪资要求：${conditions.salaryText}。`)
  }
  if (conditions.workExpYearsText) {
    lines.push(`工作经验：岗位要求的经验为 ${conditions.workExpYearsText}（按岗位标注的经验要求判断）。`)
  }
  if (conditions.workExp?.length) {
    lines.push(`工作经验：${conditions.workExp.join('、')}。`)
  }
  if (conditions.degrees?.length) {
    lines.push(`学历要求：${conditions.degrees.join('、')}。`)
  }
  if (conditions.companyDescription) {
    lines.push(
      `期望的公司：${conditions.companyDescription}（这是对公司的描述，不一定是精确的公司名；` +
        '请结合你对公司的了解判断，拿不准的不要猜测）。'
    )
  }
  if (conditions.companies?.length) {
    lines.push(`只在以下公司中寻找：${conditions.companies.join('、')}。`)
  }
  if (conditions.blockCompanies?.length) {
    lines.push(`排除公司名匹配以下内容的职位：${conditions.blockCompanies.join('、')}。`)
  }
  if (conditions.keywords?.length) {
    lines.push(
      `职位关键词：${conditions.keywords.join('、')}（这些是职业方向，不是字面词；` +
        '请按岗位职责判断，只有职责高度重合、可以互相替代的岗位才算同一方向，' +
        '不要因为名称里含有相同的字就扩展到别的方向）。'
    )
  }
  if (conditions.regexLines?.length) {
    const logic =
      conditions.matchLogic === 2
        ? '以下条件满足任一匹配即可'
        : `以下条件需${MATCH_LOGIC_LABELS[conditions.matchLogic] ?? '全部匹配'}`
    const body = `${logic}：${conditions.regexLines.join('；')}`
    lines.push(
      conditions.jobDirection ? `职位方向：${conditions.jobDirection}（${body}）。` : `${body}。`
    )
  }
  if (conditions.activeRange) {
    lines.push(`${conditions.activeRange}。`)
  }

  const notSuit = normalizeNotSuitConfig(
    conditions.notSuit ?? {
      jobNotMatchStrategy: conditions.jobNotMatchStrategy ?? conditions.markStrategy
    }
  )
  const notSuitLines = [
    formatNotSuitLine(
      '工作地',
      notSuit.expectCityNotMatchStrategy,
      notSuit.strategyScopeOptionWhenMarkJobCityNotMatch,
      Boolean(conditions.cities?.length)
    ),
    formatNotSuitLine(
      '薪资',
      notSuit.expectSalaryNotMatchStrategy,
      notSuit.strategyScopeOptionWhenMarkSalaryNotMatch,
      Boolean(conditions.salaryText)
    ),
    formatNotSuitLine(
      '工作经验',
      notSuit.expectWorkExpNotMatchStrategy,
      notSuit.strategyScopeOptionWhenMarkJobWorkExpNotMatch,
      Boolean(conditions.workExpYearsText || conditions.workExp?.length)
    ),
    formatNotSuitLine(
      '公司名命中屏蔽正则',
      notSuit.blockCompanyNameRegMatchStrategy,
      undefined,
      Boolean(conditions.blockCompanies?.length)
    ),
    formatNotSuitLine(
      '职位名称/类型/描述',
      notSuit.jobNotMatchStrategy,
      undefined,
      Boolean(conditions.regexLines?.length || conditions.keywords?.length)
    ),
    formatNotSuitLine(
      'BOSS 活跃度',
      notSuit.jobNotActiveStrategy,
      undefined,
      Boolean(conditions.activeRange)
    )
  ].filter(Boolean)
  lines.push(...notSuitLines)

  if (!lines.length) return EMPTY_PROMPT_DRAFT

  return [
    PROMPT_PREMISE,
    '请帮我筛选符合以下条件的职位：',
    ...lines.map((line, index) => `${index + 1}. ${line}`),
    '请逐条判断；没有明确符合或明确不符合的职位请跳过，不要猜测。'
  ].join('\n')
}

/** 正则/字符串表单 → Prompt 草稿。 */
export function buildPromptDraftFromRegexForm(form = {}) {
  return renderPromptFromConditions(normalizeRegexFormToPromptConditions(form))
}

/** 向导结构化条件 → Prompt 草稿；没有任何条件时用固定的“看到就投递”草稿。 */
export function buildPromptDraftFromWizard(conditions = {}) {
  const draft = renderPromptFromConditions(normalizeWizardToPromptConditions(conditions))
  return draft === EMPTY_PROMPT_DRAFT ? WIZARD_EMPTY_PROMPT_DRAFT : draft
}

/** 润色结果兜底：模型可能改写或丢掉开头那句，统一补回来。 */
export function ensurePromptPremise(prompt) {
  const text = typeof prompt === 'string' ? prompt.trim() : ''
  if (!text) return ''
  const firstLine = text.split('\n', 1)[0]
  return /用中文(?:回应|回答)/.test(firstLine) ? text : `${PROMPT_PREMISE}\n${text}`
}

/** 润色的默认输出预算（见 `pickPolishMaxTokens`） */
export const DEFAULT_POLISH_MAX_TOKENS = 8192

/**
 * 润色的 max_tokens。
 *
 * 推理模型的思考过程也占 max_tokens：deepseek-reasoner 在正常长度的草稿上思考
 * 就要 9000+ token，预算给小了最终回答为空（finish_reason=length、content 为空）。
 * 用户为每个模型配置的「解读最大输出 token」是这个模型的经验值，优先沿用；
 * 没配时给一个足够大的默认值。
 */
export function pickPolishMaxTokens(config = {}) {
  const configured = Number(config?.explanationMaxTokens)
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_POLISH_MAX_TOKENS
}

/**
 * LLM 润色消息。把“基准草稿”和“原始条件”都给它，并在 system 里明确：
 * 除正则外不得增删条件；正则只用于理解意图，输出必须是自然语言。
 */
export function buildPromptPolishMessages({ draft, conditions = {} }) {
  return [
    {
      role: 'system',
      content:
        '你是职位筛选 Prompt 的文字编辑。只能改写用户给出的基准草稿，让表达更自然、' +
        '更清晰；严禁无依据地增删、弱化或改变任何筛选条件、数字、公司名和城市。' +
        '基准草稿和结构化条件里的正则表达式只用于理解意图：输出中**不得保留任何正则表达式写法**' +
        '（如 ^、$、.*、\\d、(?:)、[abc]、{2,} 等），要把每条正则改写成它想表达的自然语言条件。' +
        '如果正则本身写错了（语法不合法，或与它要表达的意思明显不符），按明显意图修正后用自然语言' +
        '写出，不要输出修复后的正则本身。' +
        `草稿开头的「${PROMPT_PREMISE}」必须原样保留在第一行。` +
        '只输出润色后的 Prompt 正文，不要解释，不要 Markdown。'
    },
    {
      role: 'user',
      content: JSON.stringify(
        {
          基准草稿: draft,
          结构化条件: conditions
        },
        null,
        2
      )
    }
  ]
}
