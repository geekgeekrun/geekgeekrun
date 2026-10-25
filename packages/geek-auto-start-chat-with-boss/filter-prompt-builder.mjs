/**
 * 从正则表单 / 向导条件生成 Prompt 草稿。
 *
 * 这里是**纯函数**：不读配置、不写配置、不调用模型。界面只负责把表单传进来，
 * 用户确认后再回填。LLM 润色是另一层（`buildPromptPolishMessages`），
 * 它的输入始终是这里的本地草稿，避免模型增删条件。
 */

const SALARY_CALCULATE_LABELS = {
  1: '月薪',
  2: '年包'
}

const MATCH_LOGIC_LABELS = {
  1: '全部匹配',
  2: '任一匹配'
}

const MARK_STRATEGY_LABELS = {
  1: '在 BOSS 上标记不合适',
  2: '在本地标记不合适，后续跳过',
  3: '只在本次运行中跳过，不标记'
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

function formatSalary(low, high, calculateWay) {
  const unit = SALARY_CALCULATE_LABELS[calculateWay] ?? '月薪'
  const lowText = low === null || low === undefined || low === '' ? '' : String(low)
  const highText = high === null || high === undefined || high === '' ? '' : String(high)
  if (!lowText && !highText) return ''
  if (lowText && highText) return `${unit} ${lowText}K-${highText}K`
  if (lowText) return `${unit} ${lowText}K 以上`
  return `${unit} ${highText}K 以下`
}

function formatRange(upperBound) {
  if (!(Number(upperBound) > 0)) return ''
  return `BOSS 活跃度在“${upperBound}”档以内（含该档）视为不活跃`
}

function formatRegex(label, pattern) {
  const text = typeof pattern === 'string' ? pattern.trim() : ''
  return text ? `${label}需匹配 /${text}/` : ''
}

export const EMPTY_PROMPT_DRAFT =
  '当前没有配置任何职位筛选条件。请至少补充城市、薪资、经验、学历、公司或职位关键词后再生成 Prompt。'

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
  const salaryText = formatSalary(
    form.expectSalaryLow,
    form.expectSalaryHigh,
    form.expectSalaryCalculateWay
  )
  const activeRange = formatRange(form.markAsNotActiveSelectedTimeRange)

  const regexLines = [
    formatRegex('职位名称', form.expectJobNameRegExpStr),
    formatRegex('职位类型/分类', form.expectJobTypeRegExpStr),
    formatRegex('职位描述', form.expectJobDescRegExpStr)
  ].filter(Boolean)

  return {
    cities,
    companies,
    workExp,
    degrees,
    blockCompanies,
    salaryText,
    activeRange,
    regexLines,
    matchLogic: form.jobDetailRegExpMatchLogic,
    markStrategy: form.jobNotMatchStrategy
  }
}

/**
 * 把向导的结构化条件转成同一套条件形状。
 * 向导的字段名与表单不同，但最终 Prompt 由同一个渲染器产出。
 */
export function normalizeWizardToPromptConditions(conditions = {}) {
  return {
    cities: compact(asArray(conditions.cities ?? conditions.expectCityList)),
    companies: compact(asArray(conditions.companies ?? conditions.expectCompanies)),
    workExp: compact(asArray(conditions.workExp ?? conditions.expectWorkExpList)),
    degrees: compact(asArray(conditions.degrees ?? conditions.expectDegreeList)),
    blockCompanies: compact(
      asArray(conditions.blockCompanies ?? conditions.blockCompanyNameRegExpStr)
    ),
    salaryText: formatSalary(
      conditions.salaryLow,
      conditions.salaryHigh,
      conditions.salaryCalculateWay
    ),
    activeRange: formatRange(conditions.activeRange),
    regexLines: [
      formatRegex('职位名称', conditions.jobNameRegExp),
      formatRegex('职位类型/分类', conditions.jobTypeRegExp),
      formatRegex('职位描述', conditions.jobDescRegExp)
    ].filter(Boolean),
    matchLogic: conditions.jobDetailRegExpMatchLogic,
    markStrategy: conditions.jobNotMatchStrategy ?? conditions.markNotSuitStrategy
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
  if (conditions.workExp?.length) {
    lines.push(`工作经验：${conditions.workExp.join('、')}。`)
  }
  if (conditions.degrees?.length) {
    lines.push(`学历要求：${conditions.degrees.join('、')}。`)
  }
  if (conditions.companies?.length) {
    lines.push(`只在以下公司中寻找：${conditions.companies.join('、')}。`)
  }
  if (conditions.blockCompanies?.length) {
    lines.push(`排除公司名匹配以下内容的职位：${conditions.blockCompanies.join('、')}。`)
  }
  if (conditions.regexLines?.length) {
    const logic =
      conditions.matchLogic === 2
        ? '以下条件满足任一匹配即可'
        : `以下条件需${MATCH_LOGIC_LABELS[conditions.matchLogic] ?? '全部匹配'}`
    lines.push(`${logic}：${conditions.regexLines.join('；')}。`)
  }
  if (conditions.activeRange) {
    lines.push(`${conditions.activeRange}。`)
  }
  if (conditions.markStrategy && conditions.markStrategy !== 3) {
    const label = MARK_STRATEGY_LABELS[conditions.markStrategy]
    if (label) lines.push(`对明确不符合的职位：${label}。`)
  }

  if (!lines.length) return EMPTY_PROMPT_DRAFT

  return [
    '请帮我筛选符合以下条件的职位：',
    ...lines.map((line, index) => `${index + 1}. ${line}`),
    '请逐条判断；没有明确符合或明确不符合的职位请跳过，不要猜测。'
  ].join('\n')
}

/** 正则/字符串表单 → Prompt 草稿。 */
export function buildPromptDraftFromRegexForm(form = {}) {
  return renderPromptFromConditions(normalizeRegexFormToPromptConditions(form))
}

/** 向导结构化条件 → Prompt 草稿。 */
export function buildPromptDraftFromWizard(conditions = {}) {
  return renderPromptFromConditions(normalizeWizardToPromptConditions(conditions))
}

/**
 * LLM 润色消息。只允许改写措辞，所以把“基准草稿”和“原始条件”都给它，
 * 并在 system 中明确禁止增删条件。
 */
export function buildPromptPolishMessages({ draft, conditions = {} }) {
  return [
    {
      role: 'system',
      content:
        '你是职位筛选 Prompt 的文字编辑。只能改写用户给出的基准草稿，让表达更自然、' +
        '更清晰；严禁增删、弱化或改变任何筛选条件、数字、正则、公司名和城市。' +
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
