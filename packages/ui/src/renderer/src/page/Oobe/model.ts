import {
  CombineRecommendJobFilterType,
  SalaryCalculateWay
} from '@geekgeekrun/sqlite-plugin/src/enums'
import {
  ALL_SALARY_TYPES,
  SALARY_MAGNITUDE_LIMITS
} from '@geekgeekrun/geek-auto-start-chat-with-boss/salary-filter.mjs'
import {
  NOT_SUIT_CONFIG_DEFAULTS,
  NOT_SUIT_SCOPE_OPTIONS,
  NOT_SUIT_STRATEGY_OPTIONS,
  normalizeNotSuitConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
import defaultBossConfigJson from '@geekgeekrun/geek-auto-start-chat-with-boss/default-config-file/boss.json'
import {
  formatJobSourceConfigToFormValue,
  formatJobSourceFormValueToConfig,
  type JobSourceFormItem
} from '@renderer/features/JobSourceDragOrderer/job-source-model'
import {
  pickSearchConditions,
  type SearchConditionsSnapshot
} from '@renderer/features/JobSourceDragOrderer/search-conditions'

export type OobeBrowserInfo = {
  executablePath: string
  browser: string
  engine?: string
  compatibility?: string
}

export type OobeInitialState = {
  cookieValid: boolean
  lastBrowser: OobeBrowserInfo | null
  llmConfigList: Record<string, unknown>[]
  llmConfigured: boolean
  agreementAccepted: boolean
  oobeCompleted: boolean
}

export type OobeStepKey =
  | 'welcome'
  | 'agreement'
  | 'browser'
  | 'login'
  | 'llmIntent'
  | 'llmConfig'
  | 'filters'
  | 'notSuit'
  | 'matchMode'
  | 'review'
  | 'search'
  | 'done'

export type OobeScreenKey =
  | 'welcome'
  | 'agreement'
  | 'browser'
  | 'login'
  | 'llmIntent'
  | 'llmConfig'
  | 'filters.cityExp'
  | 'filters.salary'
  | 'filters.jobType'
  | 'notSuit'
  | 'matchMode'
  | 'review'
  | 'search'
  | 'done'

export type OobeLlmIntent = 'yes' | 'no' | null
export type OobeMatchType = 'regex' | 'ai'

export type OobeLlmConfigState = {
  id?: string
  providerCompleteApiUrl: string
  providerApiSecret: string
  model: string
  reasoningEffort: string
  explanationMaxTokens: number
  serveWeight: number
  enabled: boolean
  friendlyName: string
  _extra: Record<string, unknown>
}

export type OobeSalaryRange = { low: number | null }

/** 与主配置页 StaticCombineBossRecommendFilter 的行结构一致；city 是城市名。 */
export type OobeStaticCombineCondition = {
  city: string | null
  salary: number | null
  experience: number | null
  degree: number | null
  industry: number | null
  scale: number | null
}

/**
 * NotSuitStrategyCard 读取的表单形状：既有策略字段（number），也有用于判断行是否可用的
 * 条件字段（城市/经验/薪资/正则）。后者只服务展示，不进入保存载荷。
 */
export type OobeNotSuitForm = Record<string, string | number | boolean | string[] | number[] | null>

export type OobeState = {
  agreementAccepted: boolean
  /**
   * 打开向导时用户已经同意过协议（安装器/上次向导写入）。
   *
   * 这是会话内快照：即使用户在本次向导里点了「同意」，也不会让协议页在流程中
   * 突然消失（当前屏幕找不到会跳回欢迎页）。只有下次打开向导才生效。
   */
  skipAgreement: boolean
  oobeCompleted: boolean
  cookieValid: boolean
  browser: {
    info: OobeBrowserInfo | null
    checked: boolean
    skipped: boolean
  }
  llmIntent: OobeLlmIntent
  llmConfigured: boolean
  /** 已填过连接信息的配置条目数（空模板不计入）。 */
  llmConfigCount: number
  /** 条目数 > 1 时，步骤先让用户选择「配置窗口」或「重置后重填」。 */
  llmConfigChoiceRequired: boolean
  /** 多模型步骤内部的两个视图：选择动作 / 内联表单。 */
  llmConfigView: 'choice' | 'form'
  /** 用户是否已选择「重置所有大模型配置以重新配置」。 */
  llmResetChosen: boolean
  llmConfig: OobeLlmConfigState
  cities: string[]
  workExpList: string[]
  salaryTypeList: number[]
  salaryCalculateWay: SalaryCalculateWay
  salaryRanges: Record<number, OobeSalaryRange>
  jobTypeNames: string[]
  jobTypeRegExp: string
  jobTypeWasConfigured: boolean
  extraJobFilterPresent: boolean
  matchType: OobeMatchType
  llmPrompt: string
  llmPromptEdited: boolean
  /** 策略字段 + 供 NotSuitStrategyCard 判断行是否可用的条件字段（后者不写回配置）。 */
  notSuit: OobeNotSuitForm
  /** 是否愿意设置搜索条件；null 表示尚未选择。 */
  searchIntent: 'yes' | 'no' | null
  /** 搜索条件步骤内部的两个视图：询问是否设置 / 编辑职位来源列表。 */
  searchView: 'question' | 'form'
  /** 职位来源列表（表单形态，含 label 与搜索关键词 children）。 */
  jobSourceList: JobSourceFormItem[]
  /** 固定组合筛选条件；进入列表页时按上一步选择的城市自动生成。 */
  staticCombineRecommendJobFilterConditions: OobeStaticCombineCondition[]
  /** 上次自动生成所用的城市，用于判断条件是否仍未被用户修改。 */
  staticConditionsSourceCities: string[]
  /** 确认页首次覆盖前抓取的旧搜索条件快照；用于收尾时判断是否变化并写历史。 */
  previousSearchConditions: SearchConditionsSnapshot | null
}

export type OobeStep = {
  key: OobeStepKey
  shortTitle: string
  title: string
  phase: string
  optional?: boolean
}

export type OobeScreen = {
  key: OobeScreenKey
  stepKey: OobeStepKey
  title: string
  subtitle: string
}

/** 固定 12 步（步骤轨固定展示，跳过的步骤也占位）。 */
export const OOBE_STEPS: OobeStep[] = [
  { key: 'welcome', shortTitle: '欢迎使用', title: '欢迎使用牛人快跑', phase: '开始' },
  { key: 'agreement', shortTitle: '用户协议', title: '用户协议', phase: '开始' },
  {
    key: 'browser',
    shortTitle: '选择浏览器',
    title: '选择浏览器',
    phase: '准备'
  },
  { key: 'login', shortTitle: '登录 BOSS', title: '登录 BOSS 直聘', phase: '准备' },
  { key: 'llmIntent', shortTitle: '大模型', title: '使用大模型', phase: '智能能力' },
  {
    key: 'llmConfig',
    shortTitle: '配置大模型',
    title: '配置大模型',
    phase: '智能能力',
    optional: true
  },
  { key: 'filters', shortTitle: '求职期望', title: '设置求职期望', phase: '求职期望' },
  {
    key: 'notSuit',
    shortTitle: '不合适处理',
    title: '不合适处理',
    phase: '求职期望'
  },
  { key: 'matchMode', shortTitle: '匹配方式', title: '匹配方式', phase: '求职期望' },
  { key: 'review', shortTitle: '确认设置', title: '确认设置', phase: '求职期望' },
  { key: 'search', shortTitle: '搜索条件', title: '设置搜索条件', phase: '搜索条件' },
  { key: 'done', shortTitle: '完成', title: '配置完成', phase: '完成' }
]

/** 手稿中的 8 个工作经验选项；值必须与 BOSS 职位经验名称一致。 */
export const OOBE_WORK_EXP_OPTIONS: Array<{ value: string; label: string; hint: string }> = [
  {
    value: '经验不限',
    label: '不限候选人经验的工作',
    hint: 'BOSS 上标注「经验不限」的职位'
  },
  {
    value: '在校生',
    label: '为正在找实习工作的同学提供的工作',
    hint: '实习 / 在校生可投的职位'
  },
  {
    value: '应届生',
    label: '正在进行校园招聘的工作',
    hint: '校招 / 应届生职位'
  },
  {
    value: '1年以内',
    label: '期望候选人有 1 年以内经验的工作',
    hint: '0-1 年'
  },
  {
    value: '1-3年',
    label: '期望候选人有 1-3 年经验的工作',
    hint: '1-3 年'
  },
  {
    value: '3-5年',
    label: '期望候选人有 3-5 年经验的工作',
    hint: '3-5 年'
  },
  {
    value: '5-10年',
    label: '期望候选人有 5-10 年经验的工作',
    hint: '5-10 年'
  },
  {
    value: '10年以上',
    label: '期望候选人有 10 年以上经验的工作',
    hint: '10 年以上'
  }
]

export const OOBE_WORK_EXP_VALUES = OOBE_WORK_EXP_OPTIONS.map((it) => it.value)

export type OobeSalaryTypeDef = {
  type: number
  label: string
  hint: string
  unit: string
  step: number
  lowKey: string
  highKey: string
}

/** 薪资计薪方式；字段名与 `boss.json` 一致，OOBE 只负责映射，不另起一套口径。 */
export const OOBE_SALARY_TYPE_DEFS: OobeSalaryTypeDef[] = [
  {
    type: 1,
    label: '全职工作',
    hint: '按月薪（千元）或年包（万元）',
    unit: '千元',
    step: 1,
    lowKey: 'expectSalaryLow',
    highKey: 'expectSalaryHigh'
  },
  {
    type: 2,
    label: '按月计薪的兼职工作',
    hint: '元 / 月',
    unit: '元/月',
    step: 10,
    lowKey: 'expectSalaryMonthYuanLow',
    highKey: 'expectSalaryMonthYuanHigh'
  },
  {
    type: 3,
    label: '按周计薪的兼职工作',
    hint: '元 / 周',
    unit: '元/周',
    step: 10,
    lowKey: 'expectSalaryWeekYuanLow',
    highKey: 'expectSalaryWeekYuanHigh'
  },
  {
    type: 4,
    label: '按天计薪的实习或兼职工作',
    hint: '元 / 天',
    unit: '元/天',
    step: 10,
    lowKey: 'expectSalaryDayYuanLow',
    highKey: 'expectSalaryDayYuanHigh'
  },
  {
    type: 5,
    label: '按小时计薪的兼职工作',
    hint: '元 / 时',
    unit: '元/时',
    step: 5,
    lowKey: 'expectSalaryHourYuanLow',
    highKey: 'expectSalaryHourYuanHigh'
  }
]

export function getSalaryTypeDef(type: number): OobeSalaryTypeDef {
  return OOBE_SALARY_TYPE_DEFS.find((it) => it.type === Number(type)) ?? OOBE_SALARY_TYPE_DEFS[0]
}

export function getSalaryUnit(type: number, calculateWay: SalaryCalculateWay): string {
  if (Number(type) !== 1) return getSalaryTypeDef(type).unit
  return calculateWay === SalaryCalculateWay.ANNUAL_PACKAGE ? '万元' : '千元'
}

/** 向导里全职工作（月薪 K / 年包 W）的输入上限；主配置页仍使用共享的 300 / 200。 */
const OOBE_FULL_TIME_SALARY_MAX = 10000

export function getSalaryMax(type: number, _calculateWay: SalaryCalculateWay): number {
  if (Number(type) === 1) {
    return OOBE_FULL_TIME_SALARY_MAX
  }
  const limits: Record<number, number> = {
    2: SALARY_MAGNITUDE_LIMITS.monthYuan,
    3: SALARY_MAGNITUDE_LIMITS.weekYuan,
    4: SALARY_MAGNITUDE_LIMITS.dayYuan,
    5: SALARY_MAGNITUDE_LIMITS.hourYuan
  }
  return limits[Number(type)] ?? SALARY_MAGNITUDE_LIMITS.monthYuan
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

export function createEmptyLlmConfig(): OobeLlmConfigState {
  return {
    providerCompleteApiUrl: '',
    providerApiSecret: '',
    model: '',
    reasoningEffort: '',
    explanationMaxTokens: 4096,
    serveWeight: 100,
    enabled: true,
    friendlyName: '',
    _extra: {}
  }
}

function hasConfiguredLlmFields(value: Record<string, unknown>): boolean {
  const url =
    typeof value.providerCompleteApiUrl === 'string' ? value.providerCompleteApiUrl.trim() : ''
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  return Boolean(url || model)
}

/** 统计真正填过 URL/model 的条目；默认 llm.json 里的空模板不算「配置过大模型」。 */
export function countConfiguredLlmConfigs(llmConfigList: Record<string, unknown>[]): number {
  if (!Array.isArray(llmConfigList)) return 0
  return llmConfigList.filter(hasConfiguredLlmFields).length
}

export function normalizeInitialLlmConfig(
  llmConfigList: Record<string, unknown>[]
): OobeLlmConfigState {
  const list = Array.isArray(llmConfigList) ? llmConfigList : []
  const source =
    list.find(
      (it) =>
        typeof it.providerCompleteApiUrl === 'string' &&
        it.providerCompleteApiUrl.trim() &&
        typeof it.model === 'string' &&
        it.model.trim()
    ) ??
    list.find(hasConfiguredLlmFields) ??
    list[0]
  if (!source) return createEmptyLlmConfig()
  const effort = typeof source.reasoningEffort === 'string' ? source.reasoningEffort : ''
  return {
    ...(typeof source.id === 'string' && source.id ? { id: source.id } : {}),
    providerCompleteApiUrl:
      typeof source.providerCompleteApiUrl === 'string' ? source.providerCompleteApiUrl : '',
    providerApiSecret: typeof source.providerApiSecret === 'string' ? source.providerApiSecret : '',
    model: typeof source.model === 'string' ? source.model : '',
    reasoningEffort: ['low', 'medium', 'high'].includes(effort) ? effort : '',
    explanationMaxTokens:
      Number.isFinite(Number(source.explanationMaxTokens)) &&
      Number(source.explanationMaxTokens) > 0
        ? Number(source.explanationMaxTokens)
        : 4096,
    serveWeight: 100,
    enabled: true,
    friendlyName: typeof source.friendlyName === 'string' ? source.friendlyName : '',
    _extra:
      source._extra && typeof source._extra === 'object' && !Array.isArray(source._extra)
        ? (source._extra as Record<string, unknown>)
        : {}
  }
}

export function createOobeState(initial: OobeInitialState): OobeState {
  const llmConfigured = initial.llmConfigured === true
  const llmConfigCount = countConfiguredLlmConfigs(initial.llmConfigList)
  return {
    agreementAccepted: initial.agreementAccepted === true,
    skipAgreement: initial.agreementAccepted === true,
    oobeCompleted: initial.oobeCompleted === true,
    cookieValid: initial.cookieValid === true,
    browser: {
      info: initial.lastBrowser ?? null,
      checked: Boolean(initial.lastBrowser),
      skipped: false
    },
    llmIntent: llmConfigured ? 'yes' : null,
    llmConfigured,
    llmConfigCount,
    llmConfigChoiceRequired: llmConfigCount > 1,
    llmConfigView: llmConfigCount > 1 ? 'choice' : 'form',
    llmResetChosen: false,
    llmConfig: normalizeInitialLlmConfig(initial.llmConfigList),
    // 求职期望、不合适处理与确认页都从空白开始，不继承任何既有筛选配置。
    cities: [],
    workExpList: [],
    salaryTypeList: [],
    salaryCalculateWay: SalaryCalculateWay.MONTH_SALARY,
    salaryRanges: {
      1: { low: null },
      2: { low: null },
      3: { low: null },
      4: { low: null },
      5: { low: null }
    },
    jobTypeNames: [],
    jobTypeRegExp: '',
    jobTypeWasConfigured: false,
    extraJobFilterPresent: false,
    matchType: 'regex',
    llmPrompt: '',
    llmPromptEdited: false,
    notSuit: normalizeNotSuitConfig(),
    searchIntent: null,
    searchView: 'question',
    jobSourceList: formatJobSourceConfigToFormValue([{ type: 'expect', enabled: true }]),
    staticCombineRecommendJobFilterConditions: [],
    staticConditionsSourceCities: [],
    previousSearchConditions: null
  }
}

export function getScreens(state: OobeState): OobeScreen[] {
  const screens: OobeScreen[] = [
    {
      key: 'welcome',
      stepKey: 'welcome',
      title: '欢迎使用牛人快跑',
      subtitle: '本程序将引导你完成配置。跟着步骤走，几分钟后就能开始自动开聊。'
    }
  ]
  // 安装器或上一次向导已经同意过协议时不再展示该步骤。
  if (!state.skipAgreement) {
    screens.push({
      key: 'agreement',
      stepKey: 'agreement',
      title: '用户协议',
      subtitle: '请阅读并同意以下条款。协议正文与安装器、首次运行界面使用同一份内容。'
    })
  }
  screens.push(
    {
      key: 'browser',
      stepKey: 'browser',
      title: '选择浏览器',
      subtitle: '本程序需要一个 Chromium 内核浏览器来访问 BOSS 直聘，帮助你在浏览器里完成操作。'
    },
    {
      key: 'login',
      stepKey: 'login',
      title: '登录 BOSS 直聘',
      subtitle: '登录后，本程序才能代表你在 BOSS 直聘上开聊。登录凭据只保存在这台电脑上。'
    },
    {
      key: 'llmIntent',
      stepKey: 'llmIntent',
      title: '你期望在本程序中使用大模型吗？',
      subtitle: '大模型可以更充分地理解职位内容、解读筛选条件，并在后续沟通中帮你写内容。'
    }
  )
  if (state.llmIntent === 'yes') {
    const showLlmChoice = state.llmConfigChoiceRequired && state.llmConfigView === 'choice'
    screens.push({
      key: 'llmConfig',
      stepKey: 'llmConfig',
      title:
        state.llmConfigChoiceRequired || state.llmConfigCount > 0
          ? '配置大模型'
          : '加入第一个大模型提供商',
      subtitle: showLlmChoice
        ? state.llmConfigCount > 1
          ? '检测到你已配置多个大模型。请选择使用「配置大模型」窗口，或重置后重新填写。'
          : state.llmConfigCount === 1
            ? '当前已有 1 份大模型配置。可以打开配置窗口修改，或重置后重新填写。'
            : '当前没有可用的大模型配置。可以打开配置窗口新增，或重置后重新填写。'
        : state.llmResetChosen
          ? state.llmConfigCount <= 1
            ? '当前只保留一份大模型配置；继续修改后保存即可。'
            : '已重置原有配置。请填写要保留的一份；保存后会覆盖其它大模型配置。'
          : state.llmConfigCount === 1
            ? '已回填现有大模型配置，可以直接修改；保存后继续下一步。'
            : '填入服务商的连接信息。配置只保存在本机，测试通过后即可在后续步骤使用 AI 匹配。'
    })
  }
  screens.push(
    {
      key: 'filters.cityExp',
      stepKey: 'filters',
      title: '我先了解一下你的求职期望',
      subtitle: '你期望在哪座城市工作？下面哪些工作适合你？都可以不选择，表示不限。'
    },
    {
      key: 'filters.salary',
      stepKey: 'filters',
      title: '你想获得怎样的薪资？',
      subtitle: '至少选择一种计薪方式；具体数字可以不填，留空表示不限制。'
    },
    {
      key: 'filters.jobType',
      stepKey: 'filters',
      title: '请选择一些契合你求职期望的职位类型',
      subtitle: '职位类型来自 BOSS 官方分类。不选择表示不限职位类型。'
    },
    {
      key: 'notSuit',
      stepKey: 'notSuit',
      title: '以上条件不适合，你想如何处理？',
      subtitle:
        '当职位不满足你设置的条件时，可以选择在 BOSS 上标记、在本地跳过，或只在本次运行中跳过。'
    },
    {
      key: 'matchMode',
      stepKey: 'matchMode',
      title: '你倾向于如何筛选职位？',
      subtitle: '字符串/正则更快、更省；大模型更懂语义，但需要配置模型并消耗额度。'
    },
    {
      key: 'review',
      stepKey: 'review',
      title: '好的，如下是你设置的筛选，检查一下看是否有问题',
      subtitle: '确认无误后保存配置。保存成功后，你就可以开始自动开聊了。'
    },
    {
      key: 'search',
      stepKey: 'search',
      title:
        state.searchView === 'form'
          ? '你想投递BOSS直聘上哪些列表里的职位？'
          : 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？',
      subtitle:
        state.searchView === 'form'
          ? '拖放条目前方的手柄调整查找顺序；点击开关启用或禁用对应列表。「通过搜索找到的职位」需要先添加关键词。'
          : '你可以点击此处打开BOSS直聘职位推荐页面来手动确认'
    },
    {
      key: 'done',
      stepKey: 'done',
      title: '你已完成配置向导，祝你成功！',
      subtitle: '后续可在主面板中调整筛选条件，或通过左侧导航重新打开本向导进行配置。'
    }
  )
  return screens
}

export function findScreenIndex(screens: OobeScreen[], key: OobeScreenKey): number {
  return screens.findIndex((it) => it.key === key)
}

export function getStepIndex(stepKey: OobeStepKey): number {
  return OOBE_STEPS.findIndex((it) => it.key === stepKey)
}

export function getFilterSubIndex(screenKey: OobeScreenKey): number {
  return ['filters.cityExp', 'filters.salary', 'filters.jobType'].indexOf(screenKey)
}

export function getFilterSubTitle(screenKey: OobeScreenKey): string {
  const titles = ['工作地与经验', '薪资', '职位类型']
  const index = getFilterSubIndex(screenKey)
  return index >= 0 ? titles[index] : ''
}

export function isLlmFormValid(config: OobeLlmConfigState): boolean {
  const url = config.providerCompleteApiUrl.trim()
  if (!/^https?:\/\//i.test(url)) return false
  try {
    new URL(url)
  } catch {
    return false
  }
  // 与 pickUsableLlmConfig 同口径：运行时要求 API Secret 非空；本地 Ollama 等
  // 不校验密钥的服务商可以填一个占位值。
  return config.model.trim().length > 0 && config.providerApiSecret.trim().length > 0
}

export function normalizeLlmConfigForIpc(config: OobeLlmConfigState): Record<string, unknown> {
  return {
    ...(config.id ? { id: config.id } : {}),
    providerCompleteApiUrl: config.providerCompleteApiUrl.trim(),
    providerApiSecret: config.providerApiSecret,
    model: config.model.trim(),
    reasoningEffort: config.reasoningEffort,
    explanationMaxTokens: config.explanationMaxTokens,
    serveWeight: config.serveWeight,
    enabled: config.enabled,
    friendlyName: config.friendlyName,
    _extra: config._extra ?? {}
  }
}

export function hasAnySalaryType(state: OobeState): boolean {
  return state.salaryTypeList.length > 0
}

export function isSalaryTypeSelected(state: OobeState, type: number): boolean {
  return state.salaryTypeList.includes(Number(type))
}

export function toggleSalaryType(state: OobeState, type: number, selected: boolean): void {
  const value = Number(type)
  const set = new Set(state.salaryTypeList)
  if (selected) set.add(value)
  else set.delete(value)
  state.salaryTypeList = [...set].sort((a, b) => a - b)
}

function roundSalary(value: number): number {
  return Math.round(value * 100) / 100
}

/** 与主配置页一致的月薪 K ↔ 年包（万元，按 12 个月）换算。 */
export function convertSalaryValue(
  value: number | null,
  from: SalaryCalculateWay,
  to: SalaryCalculateWay
): number | null {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null
  const number = Number(value)
  if (from === to) return number
  if (from === SalaryCalculateWay.MONTH_SALARY && to === SalaryCalculateWay.ANNUAL_PACKAGE) {
    return roundSalary((number / 10) * 12)
  }
  if (from === SalaryCalculateWay.ANNUAL_PACKAGE && to === SalaryCalculateWay.MONTH_SALARY) {
    return roundSalary((number * 10) / 12)
  }
  return number
}

export function changeSalaryCalculateWay(state: OobeState, next: SalaryCalculateWay): void {
  if (state.salaryCalculateWay === next) return
  const range = state.salaryRanges[1] ?? { low: null }
  state.salaryRanges[1] = {
    low: convertSalaryValue(range.low, state.salaryCalculateWay, next)
  }
  state.salaryCalculateWay = next
}

/** 两侧都填写且填反时，按用户意图收敛为 low <= high，而不是静默丢弃。 */
export function normalizeSalaryRange(range: OobeSalaryRange): OobeSalaryRange {
  return { low: toNumberOrNull(range.low) }
}

export function formatSalaryValue(
  value: number | null,
  type: number,
  calculateWay: SalaryCalculateWay
): string {
  if (value === null || value === undefined) return ''
  const unit = getSalaryUnit(type, calculateWay)
  return `${value}${unit}`
}

/**
 * 月薪 K 输入框下方的换算提示：K × 1000 元，带千分位。
 *
 * 输入框的 `precision` 是 0，K 值来自年包换算时可能带小数（如 166.67 显示为
 * 167），这里按输入框展示的整数 K 换算，避免备注与上方数字对不上。
 * 没有填值（或四舍五入后为 0）时返回空字符串，调用方据此隐藏提示。
 */
export function formatMonthlySalaryYuan(value: number | null | undefined): string {
  const number = toNumberOrNull(value)
  if (number === null) return ''
  const k = Math.round(number)
  if (k <= 0) return ''
  return new Intl.NumberFormat('zh-CN').format(k * 1000)
}

export function formatSalaryRange(
  range: OobeSalaryRange | undefined,
  type: number,
  calculateWay: SalaryCalculateWay
): string {
  if (!range) return '不限'
  const low = formatSalaryValue(range.low, type, calculateWay)
  // 本向导只设置下限；上限固定为不设限（如需上限，完成后到主面板调整）。
  return low ? `${low}以上` : '不限'
}

export function describeSalaryTypes(state: OobeState): string[] {
  if (!state.salaryTypeList.length) return []
  return state.salaryTypeList.map((type) => {
    const def = getSalaryTypeDef(type)
    const wayText =
      type === 1 && state.salaryCalculateWay === SalaryCalculateWay.ANNUAL_PACKAGE ? '年包' : ''
    const range = formatSalaryRange(state.salaryRanges[type], type, state.salaryCalculateWay)
    return `${def.label}${wayText ? `（${wayText}）` : ''}：${range}`
  })
}

/**
 * 本向导管理的字段载荷（也用于生成 Prompt 与 AI 复核）。
 *
 * 只包含向导里出现过的字段；未出现的（期望公司、活跃度、职位来源、名称/描述正则等）
 * 不在载荷里。完成时由 `buildCompleteBossConfigFromPayload` 以模板默认值为底整体覆盖，
 * 因此缺失字段会回落默认值，而不是保留主面板旧值。
 */
export function buildOobeFilterPayload(state: OobeState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    expectCityList: [...state.cities],
    expectWorkExpList: OOBE_WORK_EXP_VALUES.filter((it) => state.workExpList.includes(it)),
    expectSalaryTypeList: [...state.salaryTypeList].sort((a, b) => a - b),
    expectSalaryCalculateWay: state.salaryCalculateWay,
    expectJobTypeRegExpStr: state.jobTypeRegExp.trim(),
    jobFilterMatchType: state.matchType,
    expectCityNotMatchStrategy: state.notSuit.expectCityNotMatchStrategy,
    strategyScopeOptionWhenMarkJobCityNotMatch:
      state.notSuit.strategyScopeOptionWhenMarkJobCityNotMatch,
    expectWorkExpNotMatchStrategy: state.notSuit.expectWorkExpNotMatchStrategy,
    strategyScopeOptionWhenMarkJobWorkExpNotMatch:
      state.notSuit.strategyScopeOptionWhenMarkJobWorkExpNotMatch,
    expectSalaryNotMatchStrategy: state.notSuit.expectSalaryNotMatchStrategy,
    strategyScopeOptionWhenMarkSalaryNotMatch:
      state.notSuit.strategyScopeOptionWhenMarkSalaryNotMatch,
    jobNotMatchStrategy: state.notSuit.jobNotMatchStrategy
  }
  if (state.matchType === 'ai' && state.llmPrompt.trim()) {
    payload.jobFilterLlmPrompt = state.llmPrompt.trim()
  }
  // 只有用户明确选择「设置搜索条件」才写职位来源列表；
  // 回答「否」时不携带该字段，整体覆盖会回落模板默认值（只投递期望职位）。
  if (state.searchIntent === 'yes') {
    payload.jobSourceList = formatJobSourceFormValueToConfig(state.jobSourceList)
    payload.combineRecommendJobFilterType = CombineRecommendJobFilterType.STATIC_COMBINE
    payload.staticCombineRecommendJobFilterConditions =
      state.staticCombineRecommendJobFilterConditions.map((it) => ({ ...it }))
  }

  for (const def of OOBE_SALARY_TYPE_DEFS) {
    const selected = state.salaryTypeList.includes(def.type)
    const range = selected
      ? normalizeSalaryRange(state.salaryRanges[def.type] ?? { low: null })
      : { low: null }
    payload[def.lowKey] = range.low
    // 向导不采集上限；显式写空，保证「至少」语义与主面板一致。
    payload[def.highKey] = null
  }
  return payload
}

/** 向导保存时按模板默认值落盘的活跃度上限；Prompt 与 AI 复核必须与运行时一致。 */
const OOBE_PROMPT_ACTIVE_RANGE = Number(defaultBossConfigJson.markAsNotActiveSelectedTimeRange) || 7

/**
 * 生成 AI Prompt 用的表单快照。
 *
 * 向导没有活跃度步骤，保存时会按模板默认值落盘（活跃度 7、活动度不匹配时在 BOSS
 * 上标记不合适 = 1）。这里显式写入这两个默认值，避免 Prompt 漏掉运行时会生效的条件。
 */
export function buildOobePromptForm(state: OobeState): Record<string, unknown> {
  return {
    ...buildOobeFilterPayload(state),
    expectCompanies: '',
    blockCompanyNameRegExpStr: '',
    expectJobNameRegExpStr: '',
    expectJobDescRegExpStr: '',
    jobDetailRegExpMatchLogic: 1,
    markAsNotActiveSelectedTimeRange: OOBE_PROMPT_ACTIVE_RANGE,
    jobNotActiveStrategy: NOT_SUIT_CONFIG_DEFAULTS.jobNotActiveStrategy
  }
}

/**
 * 传给 AI 复核的结构化条件；不含 Prompt 与个人凭据。
 *
 * 复核必须覆盖保存后实际生效的全部条件：向导没有活跃度步骤，但落盘时会用模板
 * 默认的活跃度 7；不合适策略也全部来自 `state.notSuit`。漏掉这些字段会让 AI 解读
 * 出「不筛选活跃度」之类与运行时不一致的结论。
 */
export function buildOobeExplanationConfig(state: OobeState): Record<string, unknown> {
  const payload = buildOobeFilterPayload(state)
  return {
    expectCompanies: [],
    blockCompanyNameRegExpStr: '',
    expectCityList: payload.expectCityList,
    expectSalaryTypeList: payload.expectSalaryTypeList,
    expectSalaryCalculateWay: payload.expectSalaryCalculateWay,
    expectSalaryLow: payload.expectSalaryLow,
    expectSalaryHigh: payload.expectSalaryHigh,
    expectSalaryMonthYuanLow: payload.expectSalaryMonthYuanLow,
    expectSalaryMonthYuanHigh: payload.expectSalaryMonthYuanHigh,
    expectSalaryWeekYuanLow: payload.expectSalaryWeekYuanLow,
    expectSalaryWeekYuanHigh: payload.expectSalaryWeekYuanHigh,
    expectSalaryDayYuanLow: payload.expectSalaryDayYuanLow,
    expectSalaryDayYuanHigh: payload.expectSalaryDayYuanHigh,
    expectSalaryHourYuanLow: payload.expectSalaryHourYuanLow,
    expectSalaryHourYuanHigh: payload.expectSalaryHourYuanHigh,
    expectWorkExpList: payload.expectWorkExpList,
    jobDetailRegExpMatchLogic: 1,
    expectJobNameRegExpStr: '',
    expectJobTypeRegExpStr: payload.expectJobTypeRegExpStr,
    expectJobDescRegExpStr: '',
    markAsNotActiveSelectedTimeRange: OOBE_PROMPT_ACTIVE_RANGE,
    // 只取 9 个策略字段；`state.notSuit` 还会被 NotSuitStrategyCard 挂上条件字段
    // （包括 markAsNotActiveSelectedTimeRange = 0），直接展开会把上面的默认活跃度覆盖掉。
    ...normalizeNotSuitConfig(state.notSuit)
  }
}

export type OobeNotSuitRow = {
  key: string
  label: string
  strategyField: string
  scopeField: string
  conditionSet: boolean
  disabledReason: string
}

export function getNotSuitRows(state: OobeState): OobeNotSuitRow[] {
  const salaryEnabled = !state.salaryTypeList.length
    ? true
    : state.salaryTypeList.length < ALL_SALARY_TYPES.length ||
      Object.values(state.salaryRanges).some((range) => toNumberOrNull(range.low) !== null)
  return [
    {
      key: 'city',
      label: '城市',
      strategyField: 'expectCityNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkJobCityNotMatch',
      conditionSet: state.cities.length > 0,
      disabledReason: '选择工作地后可设置'
    },
    {
      key: 'workExp',
      label: '工作经验',
      strategyField: 'expectWorkExpNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkJobWorkExpNotMatch',
      conditionSet: state.workExpList.length > 0,
      disabledReason: '选择工作经验后可设置'
    },
    {
      key: 'salary',
      label: '薪资',
      strategyField: 'expectSalaryNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkSalaryNotMatch',
      conditionSet: salaryEnabled,
      disabledReason: '设置薪资条件后可设置'
    },
    {
      key: 'jobDetail',
      label: '职位类型',
      strategyField: 'jobNotMatchStrategy',
      scopeField: '',
      conditionSet: Boolean(state.jobTypeRegExp.trim()),
      disabledReason: '选择职位类型后可设置'
    }
  ]
}

export function getNotSuitStrategyName(value: unknown): string {
  if (value === undefined || value === null || value === '') return ''
  const option = NOT_SUIT_STRATEGY_OPTIONS.find((it) => it.value === Number(value))
  return option?.shortName ?? ''
}

export function getNotSuitScopeName(value: unknown): string {
  if (value === undefined || value === null || value === '') return ''
  const option = NOT_SUIT_SCOPE_OPTIONS.find((it) => it.value === Number(value))
  return option?.shortName ?? ''
}

/** 处理“切换大模型意愿”时的一致性：不用大模型就不能保持 AI 匹配。 */
export function setLlmIntent(state: OobeState, intent: OobeLlmIntent): void {
  state.llmIntent = intent
  if (intent !== 'yes') {
    state.matchType = 'regex'
  }
}

export function setSearchIntent(state: OobeState, intent: 'yes' | 'no'): void {
  state.searchIntent = intent
}

const EMPTY_ANY_COMBINE_FILTER = {
  cityList: [],
  salaryList: [],
  experienceList: [],
  degreeList: [],
  scaleList: [],
  industryList: []
}

/**
 * 向导保存后最终生效的搜索条件快照。
 *
 * 回答「否」或尚未回答时整体覆盖会回落模板默认值（只投递期望职位、固定组合、无条件）；
 * 回答「是」时取当前表单的职位来源与固定组合条件，遍历方式固定为固定组合。
 */
export function buildOobeSearchConditionsSnapshot(state: OobeState): SearchConditionsSnapshot {
  if (state.searchIntent !== 'yes') {
    return pickSearchConditions({
      __jobSourceList: formatJobSourceConfigToFormValue([{ type: 'expect', enabled: true }]),
      combineRecommendJobFilterType: CombineRecommendJobFilterType.STATIC_COMBINE,
      staticCombineRecommendJobFilterConditions: [],
      anyCombineRecommendJobFilter: { ...EMPTY_ANY_COMBINE_FILTER },
      isSkipEmptyConditionForCombineRecommendJobFilter: false
    })
  }
  return pickSearchConditions({
    __jobSourceList: state.jobSourceList,
    combineRecommendJobFilterType: CombineRecommendJobFilterType.STATIC_COMBINE,
    staticCombineRecommendJobFilterConditions: state.staticCombineRecommendJobFilterConditions,
    anyCombineRecommendJobFilter: { ...EMPTY_ANY_COMBINE_FILTER },
    isSkipEmptyConditionForCombineRecommendJobFilter: false
  })
}

function createStaticCondition(city: string): OobeStaticCombineCondition {
  return {
    city,
    salary: null,
    experience: null,
    degree: null,
    industry: null,
    scale: null
  }
}

function staticConditionsSignature(conditions: OobeStaticCombineCondition[]): string {
  return JSON.stringify(
    conditions.map((it) => ({
      city: it.city ?? null,
      salary: it.salary ?? null,
      experience: it.experience ?? null,
      degree: it.degree ?? null,
      industry: it.industry ?? null,
      scale: it.scale ?? null
    }))
  )
}

/**
 * 进入职位来源列表页时，按用户上一步选择的城市生成固定组合条件（每城一条，仅城市有值）。
 *
 * 只在当前条件仍是上次自动生成的结果时重新生成；用户手动改过（加薪资/学历等）就保留，
 * 避免返回上一步再进来时覆盖编辑。
 */
export function syncStaticConditionsFromCities(state: OobeState): void {
  const previousAuto = state.staticConditionsSourceCities.map(createStaticCondition)
  const untouched =
    state.staticCombineRecommendJobFilterConditions.length === 0 ||
    staticConditionsSignature(state.staticCombineRecommendJobFilterConditions) ===
      staticConditionsSignature(previousAuto)
  if (!untouched) return
  state.staticConditionsSourceCities = [...state.cities]
  state.staticCombineRecommendJobFilterConditions = state.cities.map(createStaticCondition)
}

export function setMatchType(state: OobeState, matchType: OobeMatchType): void {
  if (matchType === 'ai' && (state.llmIntent !== 'yes' || !state.llmConfigured)) {
    return
  }
  state.matchType = matchType
}

export function toIpcPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
