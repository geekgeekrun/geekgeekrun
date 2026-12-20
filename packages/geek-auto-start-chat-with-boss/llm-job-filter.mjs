import { completes, extractReasoningContent } from '@geekgeekrun/utils/gpt-request.mjs'
import { parseLlmJson } from './llm-json.mjs'

// 兼容既有调用方/测试的导入路径；实现已收敛到 llm-json.mjs
export { parseLlmJson }

/**
 * 用大模型做职位筛选。
 *
 * 这个模块只做三件事：校验/挑选 LLM 配置、拼 prompt、把模型输出规范化。
 * 不碰 puppeteer，也不决定“要不要标记”——标记动作由调用方按现有策略执行。
 *
 * 失败语义：每个阶段最多尝试 `retries + 1` 次（默认 3 次）；仍失败就抛
 * `LlmJobFilterError`，由 worker 终止任务并弹窗告诉用户。不要在这里静默降级成
 * “全部符合”——那会把筛选失败变成误投。
 */

export const LLM_LIST_REASON_TYPES = Object.freeze([
  'company',
  'experience',
  'education',
  'salary',
  'city',
  'other'
])

export const LLM_DETAIL_REASON_TYPES = Object.freeze(['jobDetail', 'active', 'other'])

/**
 * 薪资判定的统一口径，列表 / 详情两阶段的 system 共用。
 *
 * 主流程的确定性薪资筛选用「区间相交、端点闭合」（`salary-filter.mjs`），
 * 但只把用户写的「月薪 40K以上」丢给模型时，它会按字面把「职位上限 40K」
 * 读成没到 40K，把 20-40K 判成不符合。两套口径分叉时 AI 模式会比确定性
 * 模式更严：配置页写下的规则与页面上的判定结果对不上。
 *
 * 所以把区间语义显式写进 system，两阶段共用同一段，避免措辞漂移。
 */
export const SALARY_MATCH_RULE_TEXT =
  '薪资按区间相交判定（边界含端点）：「N以上」视为 [N, 正无穷)，「N以下」视为 [0, N]，「A-B」视为 [A, B]；' +
  '职位标注的区间与用户期望区间有任何重叠（包括只在端点相等）就算薪资符合。' +
  '例如用户要求「月薪 40K以上」、职位标注「20-40K」，两者在 40K 相交，应判薪资符合；' +
  '只有职位上限低于用户下限（如要求 40K以上、职位 15-35K）或职位下限高于用户上限时，才算薪资不符合。' +
  '月薪 K 与年包（万）按「月薪 × 发薪月数 ÷ 10」折算成万元/年后再比较，未写发薪月数按 12 个月算；' +
  '月薪 K / 元每月 / 元每周 / 元每天 / 元每小时之间不要直接比较数字，只在同一种计薪方式内比较；' +
  '职位薪资文案解析不出区间时，不要据此判为不符合。'

/**
 * 工作经验的统一口径，列表 / 详情两阶段共用。
 *
 * BOSS 的经验要求是区间文案（如「1-3年」「3-5年」「10年以上」），用户在向导里
 * 填的是年数区间（如「2-10 年」）。只把两者原样交给模型时，它会按字面把「职位
 * 上限 3 年」读成「低于期望下限 2 年」，把区间相交的职位判成不符合。与薪资同理，
 * 把区间语义写进两阶段 system，避免 AI 模式比用户意图更严。
 */
export const EXPERIENCE_MATCH_RULE_TEXT =
  '工作经验按区间相交判定（边界含端点）：「A-B 年」视为 [A, B]，「N 年以上」视为 [N, 正无穷)，「N 年以内」视为 [0, N]；' +
  '职位的经验要求区间与用户期望区间有任何重叠（包括只在端点相等）就算经验符合；用户给出多个经验区间时，与其中任意一个区间相交即算符合。' +
  '例如用户要求「2-10 年」、职位标注「1-3 年」，两者在 2-3 年相交，应判经验符合；' +
  '只有职位上限低于用户下限（如要求 2-10 年、职位「1 年以内」）或职位下限高于用户上限时，才算经验不符合。' +
  '「经验不限」「在校/应届」等不含年数的经验文案视为不设经验限制，不要据此判为不符合；' +
  '职位经验文案解析不出年数区间时，也不要据此判为不符合。'

/**
 * 职位方向的判定口径，仅详情阶段使用。
 *
 * 列表阶段看不到职位描述，只能按职位名称/类型粗筛；到了详情阶段，职位描述才是
 * 实际职责与工作内容的依据。招聘者选错 BOSS 职位类型的情况真实存在（例如把游戏
 * 客户端岗位标成「前端开发工程师」），只看类型/名称会把这类职位误开聊。
 * 列表阶段不引入这段规则：否则会在没有描述时误杀名称不标准的职位。
 *
 * 口径不绑定行业术语：本工具的受众不只有研发，销售、行政、产品等岗位同样适用，
 * 所以统一用「实际职责、工作内容与所需技能」，避免只有 IT 行业才用的说法。
 */
export const JOB_DIRECTION_RULE_TEXT =
  '字段对应关系：jobName 是职位名称，positionName 是 BOSS 职位类型分类，postDescription 是职位描述。' +
  '职位类型与职位名称只是招聘者填写的标签，可能选错或笼统填写；判断职位是否属于用户要求的职业方向时，以职位描述里的实际职责、工作内容与所需技能为主要依据。' +
  '当用户要求了职业方向（职位关键词、职位类型或职位名称），而职位类型或名称看起来匹配、职位描述的实际职责、工作内容与所需技能却明显属于另一个职业方向时，应判为不符合（reasonType 用 jobDetail），不要因为类型/名称匹配就判为符合。' +
  '例如用户要求 Web 前端，职位类型写「前端开发工程师」，但职位描述是游戏客户端 / Unity / C++ 开发、没有 Web 前端职责，应判为不符合；同理，用户要求销售、行政或产品方向时，职位描述里的实际业务、职能与所需能力才是依据。' +
  '职位描述里偶然出现一次目标方向的关键词，不足以证明方向匹配，要看主要职责、工作内容与所需技能。' +
  '职位描述过短或没有有效信息、无法判断实际方向时，不要据此判为不符合，应结合其它字段判断。'

/**
 * 排除项的判定口径，详情阶段使用。
 *
 * 用户写「排除外包/驻场/劳务派遣」「不要全栈/后端」时，模型容易退化成关键词包含匹配，
 * 把「前端工程师（AI 辅助开发方向）」因为描述里提到 Java、后端协作或外包项目经验而误杀。
 * 排除项要按职位/公司的实际性质判断，关键词只作为线索。
 */
export const EXCLUSION_RULE_TEXT =
  '用户要求排除某类职位或公司时，按职位描述的主要职责、岗位性质与公司性质判断，不要按关键词字面匹配：' +
  '排除词偶然出现在技术栈、协作对象、公司介绍或过往项目经历中，不足以判为不符合；' +
  '只有职位/公司的实际性质属于用户要排除的那一类（如岗位本身就是外包驻场、公司主业是人力外包）时才判不符合。' +
  '无法判断时用 unknown，不要猜。'

/**
 * 筛选 system prompt 的语义版本，写进缓存 key。
 *
 * 只改 system 里的判定口径、不改用户 Prompt 时，用户 Prompt 的哈希不变，
 * 旧缓存会一直命中旧口径。改动 `buildListFilterMessages` /
 * `buildDetailFilterMessages` 的 system 正文后必须 +1，让旧结果自然失效。
 */
export const LLM_FILTER_PROMPT_VERSION = 5

/**
 * 简历输入的判定口径，列表 / 详情两阶段共用。
 *
 * 用户 Prompt 仍是唯一筛选意图来源；简历只提供候选人的技能、经历与学历背景。
 * 明确要求模型不得把简历内容当作新增筛选条件，也不得把简历原文写进 explain/reason。
 */
export const RESUME_MATCH_RULE_TEXT =
  '用户可能提供一份或多份简历作为候选人背景（以「# 简历：别名」分节）。判断职位是否匹配时，把简历中的技能、经历、学历与期望与职位要求一起考虑；多份简历视为同一个候选人的不同版本，任意一份匹配即可视为候选人符合。用户筛选要求优先，简历只用于判断匹配程度，不要把它当作新增的筛选条件，也不要在 explain 或 reason 里粘贴简历原文。'

export class LlmJobFilterError extends Error {
  constructor(message, { cause } = {}) {
    super(message)
    this.name = 'LlmJobFilterError'
    this.code = 'LLM_UNAVAILABLE'
    if (cause) this.cause = cause
  }
}

function isUsableLlmConfig(config) {
  if (!config || typeof config !== 'object') return false
  return (
    typeof config.providerCompleteApiUrl === 'string' &&
    /^https?:\/\//.test(config.providerCompleteApiUrl) &&
    typeof config.providerApiSecret === 'string' &&
    config.providerApiSecret.trim().length > 0 &&
    typeof config.model === 'string' &&
    config.model.trim().length > 0
  )
}

/**
 * llm.json 至少有一条可用配置。
 *
 * 与界面 `check-if-llm-config-list-valid` 的约定一致：只有一条时即使
 * `enabled=false` 也视为可用（历史配置只有一个模型时不会填 enabled）；
 * 多条时必须有 `enabled: true` 的可用项。
 */
export function hasUsableLlmConfig(list) {
  if (!Array.isArray(list) || list.length === 0) return false
  if (list.length === 1) return isUsableLlmConfig(list[0])
  return list.some((it) => it?.enabled === true && isUsableLlmConfig(it))
}

export function pickUsableLlmConfig(list) {
  if (!Array.isArray(list) || list.length === 0) return null
  if (list.length === 1) return isUsableLlmConfig(list[0]) ? list[0] : null
  return list.find((it) => it?.enabled === true && isUsableLlmConfig(it)) ?? null
}

function truncate(value, max) {
  const text = typeof value === 'string' ? value : ''
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * 列表阶段只传列表里看得见的字段；活跃度、职位描述等详情字段不参与列表判定，
 * 不要加进来（列表阶段没有活跃度，活跃度只在详情阶段判断）。
 */
export function toListJobView(job) {
  return {
    index: job.__index,
    id: job.encryptJobId ?? job.encryptId ?? '',
    company: job.brandName ?? job.companyName ?? '',
    jobName: job.jobName ?? job.positionName ?? '',
    experience: job.jobExperience ?? job.experienceName ?? '',
    degree: job.degreeName ?? job.degree ?? job.jobDegree ?? '',
    salary: job.salaryDesc ?? job.salary ?? '',
    city: job.cityName ?? job.city ?? ''
  }
}

/**
 * 只挑出还没送给模型判定过的职位。
 *
 * 列表会随下滚不断增加，每次全量重判会把已分析过的职位再计费一遍；
 * 缺 `encryptJobId` 的条目无法去重，直接跳过。
 */
export function pickUnanalyzedJobs(jobs, analyzedJobIds) {
  return jobs.filter((job) => job.encryptJobId && !analyzedJobIds.has(job.encryptJobId))
}

/** 详情阶段：职位描述截断，避免单条职位把上下文撑爆 */
export function toDetailJobView(job) {
  return {
    ...job,
    postDescription: truncate(job?.postDescription, 4000)
  }
}

function userPayloadWithResume(payload, resumeMarkdown) {
  const resume = typeof resumeMarkdown === 'string' ? resumeMarkdown.trim() : ''
  return resume ? { ...payload, 我的简历: resume } : payload
}

export function buildListFilterMessages({ prompt, jobs, resumeMarkdown = '' }) {
  const views = jobs.map((job, index) => toListJobView({ ...job, __index: index }))
  const hasResume = typeof resumeMarkdown === 'string' && resumeMarkdown.trim() !== ''
  return [
    {
      role: 'system',
      content: [
        '你是职位筛选器。只依据用户要求和职位字段判断，不要臆测。',
        '当前阶段只能依据列表里可见的字段：职位 id、公司、职位名称、工作经验、学历、薪资、工作地。',
        '列表阶段是粗筛：详情页才有的信息（BOSS 活跃度、职位描述、职位类型等）不参与列表判定；不要因为缺少这些信息、或用户筛选要求里提到这些条件，就把职位放进 unknown 或 mismatch。',
        'match 表示“进入详情复核”，不是最终通过：只要列表可见字段没有明确违反用户要求，就放进 match，由详情阶段继续判断活跃度、职位描述等条件。',
        SALARY_MATCH_RULE_TEXT,
        EXPERIENCE_MATCH_RULE_TEXT,
        ...(hasResume ? [RESUME_MATCH_RULE_TEXT] : []),
        '输出必须是 JSON（不要 markdown 代码块、不要解释），结构：',
        '{"match":[{"index":0,"score":85,"explain":"...","reason":"..."}],"mismatch":[{"index":1,"score":20,"reasonType":"company|experience|education|salary|city|other","explain":"...","reason":"...","shouldMarkNotSuit":true}],"unknown":[2]}',
        'index 是本次 jobs 数组的 0-based 下标，不是职位 id。',
        'unknown 只用于列表可见字段本身缺失或自相矛盾、无法形成判断的情况；缺详情信息不算 unknown。',
        'score 是 0-100 的匹配度整数；explain 是一句话见解；reason 是不符合时的具体理由。',
        'reasonType 必须是给定枚举之一；shouldMarkNotSuit 表示用户要求“不符合就标记不合适”时为 true。',
        '如果用户没有要求标记，shouldMarkNotSuit 一律 false。'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify(
        userPayloadWithResume(
          {
            用户筛选要求: prompt,
            职位列表: views
          },
          resumeMarkdown
        )
      )
    }
  ]
}

export function buildDetailFilterMessages({ prompt, job, resumeMarkdown = '' }) {
  const hasResume = typeof resumeMarkdown === 'string' && resumeMarkdown.trim() !== ''
  return [
    {
      role: 'system',
      content: [
        '你是职位筛选器。只依据用户要求和职位详情判断，不要臆测。',
        '当前阶段依据：职位名称、职位类型、职位描述、BOSS 活跃度（也可参考公司、经验、学历、薪资、工作地）。',
        SALARY_MATCH_RULE_TEXT,
        EXPERIENCE_MATCH_RULE_TEXT,
        JOB_DIRECTION_RULE_TEXT,
        EXCLUSION_RULE_TEXT,
        ...(hasResume ? [RESUME_MATCH_RULE_TEXT] : []),
        '输出必须是 JSON（不要 markdown 代码块、不要解释），结构：',
        '{"match":true,"score":85,"reasonType":"jobDetail|active|other","explain":"...","reason":"...","shouldMarkNotSuit":false}',
        'match 只能是 true / false / null：null 表示信息不足、没有明确把握，调用方会跳过。',
        'score 是 0-100 的匹配度整数；explain 是一句话见解；reason 是不符合时的具体理由。',
        '只有 match=false 且用户要求标记时，shouldMarkNotSuit 才为 true。'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify(
        userPayloadWithResume(
          {
            用户筛选要求: prompt,
            职位详情: toDetailJobView(job)
          },
          resumeMarkdown
        )
      )
    }
  ]
}

function normalizeEntry(entry) {
  if (typeof entry === 'number') return { index: entry }
  if (entry && typeof entry === 'object') return entry
  return null
}

/** 模型没给评分或给了非法值时记 -1（数据库列非空） */
function normalizeMatchScore(value) {
  const score = Number(value)
  if (!Number.isFinite(score)) return -1
  return Math.max(0, Math.min(100, Math.round(score)))
}

function normalizeExplain(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * 把列表阶段的输出规范化为与输入下标一一对应的决策数组。
 * 模型漏掉的项按 unknown 处理——这是“没有明确符合不符合就跳过”的落地点。
 */
export function normalizeListDecision(payload, count) {
  const decisions = Array.from({ length: count }, () => ({
    status: 'unknown',
    reasonType: 'other',
    matchScore: -1,
    explain: '',
    reason: '',
    shouldMarkNotSuit: false
  }))
  if (!payload || typeof payload !== 'object') return decisions

  const seen = new Set()
  const take = (entry, status) => {
    const normalized = normalizeEntry(entry)
    if (!normalized) return
    const index = Number(normalized.index)
    if (!Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) return
    seen.add(index)
    decisions[index] = {
      status,
      reasonType: LLM_LIST_REASON_TYPES.includes(normalized.reasonType)
        ? normalized.reasonType
        : 'other',
      matchScore: normalizeMatchScore(normalized.score),
      explain: normalizeExplain(normalized.explain),
      reason: typeof normalized.reason === 'string' ? normalized.reason : '',
      shouldMarkNotSuit: status === 'mismatch' && normalized.shouldMarkNotSuit === true
    }
  }

  for (const entry of Array.isArray(payload.match) ? payload.match : []) take(entry, 'match')
  for (const entry of Array.isArray(payload.mismatch) ? payload.mismatch : []) {
    take(entry, 'mismatch')
  }
  // unknown 列表只用于显式声明；未提到的项已经默认 unknown
  return decisions
}

export function normalizeDetailDecision(payload) {
  if (!payload || typeof payload !== 'object') {
    return {
      status: 'unknown',
      reasonType: 'other',
      matchScore: -1,
      explain: '',
      reason: '',
      shouldMarkNotSuit: false
    }
  }
  if (payload.match === true) {
    return {
      status: 'match',
      reasonType: 'other',
      matchScore: normalizeMatchScore(payload.score),
      explain: normalizeExplain(payload.explain),
      reason: typeof payload.reason === 'string' ? payload.reason : '',
      shouldMarkNotSuit: false
    }
  }
  if (payload.match === false) {
    return {
      status: 'mismatch',
      reasonType: LLM_DETAIL_REASON_TYPES.includes(payload.reasonType)
        ? payload.reasonType
        : 'other',
      matchScore: normalizeMatchScore(payload.score),
      explain: normalizeExplain(payload.explain),
      reason: typeof payload.reason === 'string' ? payload.reason : '',
      shouldMarkNotSuit: payload.shouldMarkNotSuit === true
    }
  }
  return {
    status: 'unknown',
    reasonType: 'other',
    matchScore: -1,
    explain: '',
    reason: '',
    shouldMarkNotSuit: false
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 列表 / 详情判定的默认输出预算 */
export const DEFAULT_JOB_FILTER_MAX_TOKENS = 16384

/**
 * 列表 / 详情判定的 max_tokens。
 *
 * 推理模型的思考过程也计入 max_tokens：deepseek-reasoner 实测 4096 会被思考
 * 吃光，最终 content 为空，表现为「模型返回中没有可解析的 JSON 对象」。
 * 用户为该模型配置的「解读最大输出 token」是这个模型的经验值，优先沿用；
 * 没配时给足默认预算。
 */
export function pickJobFilterMaxTokens(config = {}) {
  const configured = Number(config?.explanationMaxTokens)
  const value =
    Number.isFinite(configured) && configured > 0
      ? configured
      : DEFAULT_JOB_FILTER_MAX_TOKENS
  return Math.max(4096, value)
}

/**
 * 请求一次 LLM 并解析；失败重试 `retries` 次。
 * 返回 `{ payload, rawContent, thinkingContent }`：`rawContent` 是模型原始输出，
 * 供调用方落日志；`thinkingContent` 是深度思考内容，随判定一起落库。
 * 注入 `request` 便于单测完全不出网。
 */
export async function requestLlmJsonWithRetry({
  llmConfig,
  messages,
  retries = 2,
  retryDelayMs = 500,
  request = completes,
  logger = console,
  purpose = 'other',
  validate
}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const completion = await request(llmConfig, messages, {
        maxTokens: pickJobFilterMaxTokens(llmConfig),
        temperature: 0.1,
        purpose
      })
      // 输出达到 max_tokens 上限被硬截断（推理模型的思考也占这个预算）。
      // 同参重试大概率继续截断，但按既有重试策略先重试，最终错误带排查指引。
      if (completion?.choices?.[0]?.finish_reason === 'length') {
        throw new Error(
          '模型输出被截断（达到最大 token 上限）：请在配置页调大「解读最大输出 token」，或减少「每次分析职位数」'
        )
      }
      const content = completion?.choices?.[0]?.message?.content
      const payload = parseLlmJson(content)
      // 能解析成 JSON 不代表结构正确；结构不对要重试，不能交给规范化静默降级。
      validate?.(payload)
      return {
        payload,
        rawContent: typeof content === 'string' ? content : '',
        thinkingContent: extractReasoningContent(completion)
      }
    } catch (err) {
      lastError = err
      logger.error?.(
        `[llm-job-filter] 第 ${attempt + 1}/${retries + 1} 次请求失败：${err?.message ?? err}`
      )
      if (attempt < retries) await sleep(retryDelayMs * (attempt + 1))
    }
  }
  throw new LlmJobFilterError(
    `AI 职位筛选请求失败（已尝试 ${retries + 1} 次）：${lastError?.message ?? lastError}`,
    { cause: lastError }
  )
}

/**
 * 模型偶尔会返回详情阶段的单个对象（如 `{"index":0,"score":88,...}`），
 * 或输出在 `{"match":[...` 中途被 max_tokens 截断、解析器只抠出第一条完整
 * 记录。它们都能通过 JSON 解析，但没有 match/mismatch/unknown 任何一个
 * 分类数组；若直接规范化，整批职位都会静默变成 unknown 并被永久跳过。
 */
function assertListPayloadShape(payload) {
  const hasDecisionBucket = ['match', 'mismatch', 'unknown'].some((key) =>
    Array.isArray(payload?.[key])
  )
  if (!hasDecisionBucket) {
    throw new Error(
      '列表判定结果缺少 match/mismatch/unknown 数组（模型输出可能被截断）：请在配置页减少「每次分析职位数」或调大「解读最大输出 token」'
    )
  }
}

/**
 * 列表阶段：返回与 jobs 等长的决策数组。
 *
 * `onResponse` 在拿到模型响应后调用一次（列表页判定不落库，调用方用它把
 * 原始响应写进日志文件）。回调抛错不影响筛选本身。
 */
export async function classifyJobListWithLlm({
  llmConfig,
  prompt,
  jobs,
  resumeMarkdown = '',
  request = completes,
  retries = 2,
  retryDelayMs = 500,
  logger = console,
  onResponse
}) {
  const { payload, rawContent, thinkingContent } = await requestLlmJsonWithRetry({
    llmConfig,
    messages: buildListFilterMessages({ prompt, jobs, resumeMarkdown }),
    request,
    retries,
    retryDelayMs,
    logger,
    purpose: 'filter_list',
    validate: assertListPayloadShape
  })
  const decisions = normalizeListDecision(payload, jobs.length).map((decision) => ({
    ...decision,
    thinkingContent
  }))
  try {
    onResponse?.({ payload, rawContent, thinkingContent, decisions })
  } catch {
    // 日志失败不能影响筛选
  }
  return decisions
}

/** 详情阶段：返回单个职位的决策 */
export async function classifyJobDetailWithLlm({
  llmConfig,
  prompt,
  job,
  resumeMarkdown = '',
  request = completes,
  retries = 2,
  retryDelayMs = 500
}) {
  const { payload, thinkingContent } = await requestLlmJsonWithRetry({
    llmConfig,
    messages: buildDetailFilterMessages({ prompt, job, resumeMarkdown }),
    request,
    retries,
    retryDelayMs,
    purpose: 'filter_detail'
  })
  return { ...normalizeDetailDecision(payload), thinkingContent }
}

/** 列表原因类别 -> 现有 notSuitConditionHandleMap 的 key */
export function listReasonTypeToHandlerKey(reasonType) {
  switch (reasonType) {
    case 'company':
      return 'companyName'
    case 'experience':
      return 'workExp'
    case 'salary':
      return 'salary'
    case 'city':
      return 'city'
    // 学历没有独立策略，归到职位详情（jobNotMatchStrategy）；
    // 其它自由文本原因同理。
    case 'education':
    case 'other':
    default:
      return 'jobDetail'
  }
}

/** 详情原因类别 -> 现有 notSuitConditionHandleMap 的 key */
export function detailReasonTypeToHandlerKey(reasonType) {
  return reasonType === 'active' ? 'active' : 'jobDetail'
}
