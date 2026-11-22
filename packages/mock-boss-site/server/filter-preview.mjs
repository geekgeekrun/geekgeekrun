/**
 * 列表卡片的筛选预览。
 *
 * 复用自动开聊脚本的评估器与「原因 → 处置策略」映射，给出每个职位在当前
 * boss.json 下会：开聊 / 标记不合适（含全部命中原因）/ 跳过，以及脚本是否会
 * 点开详情。只用于 mock 页面调试，不写库、不调用模型。
 *
 * `jobFilterMatchType=ai` 时无法本地预测模型结果：返回 `unknown`，页面只展示
 * 公司高亮等确定性信息，并提示需运行脚本。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSalary } from '@geekgeekrun/sqlite-plugin/dist/utils/parser.js'
import {
  MarkAsNotSuitOp,
  MarkAsNotSuitReason,
  StrategyScopeOptionWhenMarkJobNotMatch
} from '@geekgeekrun/sqlite-plugin/dist/enums.js'
import { evaluateJobForRegexFilters } from '../../geek-auto-start-chat-with-boss/filter-evaluator.mjs'
import { simulationState } from './simulation-state.mjs'
import { matchesWorkExperience } from '../../geek-auto-start-chat-with-boss/work-exp-filter.mjs'
import {
  NOT_SUIT_CONDITION_REASON_MAP,
  buildNotSuitConditionMap,
  pickNotSuitMarkCondition
} from '../../geek-auto-start-chat-with-boss/not-suit-reasons.mjs'
import {
  isSalaryFilterDimensionEnabled,
  isSalarySuit,
  isSalaryTypeAllowed,
  resolveJobSalaryType
} from '../../geek-auto-start-chat-with-boss/salary-filter.mjs'
import { isBossNotActive } from '../../geek-auto-start-chat-with-boss/boss-activeness.mjs'
import { resolveRuntimeHome } from './job-source.mjs'

const MARK_CONDITION_LABELS = {
  companyName: '公司名称',
  active: 'BOSS活跃度',
  city: '工作城市',
  workExp: '工作经验',
  jobDetail: '职位详情',
  salary: '薪资'
}

const MARK_REASON_LABELS = {
  [MarkAsNotSuitReason.BOSS_INACTIVE]: 'BOSS不活跃',
  [MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON]: '手动标记不合适',
  [MarkAsNotSuitReason.JOB_NOT_SUIT]: '职位不合适',
  [MarkAsNotSuitReason.JOB_CITY_NOT_SUIT]: '工作地不合适',
  [MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT]: '工作经验不合适',
  [MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT]: '薪资不合适',
  [MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT]: '公司名称不匹配'
}

const MARK_OP_LABELS = {
  [MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS]:
    '在 BOSS 直聘上标记（BOSS 推荐新职位置换）',
  [MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL]:
    '在本地数据库标记（7 天内再遇到直接跳过）',
  [MarkAsNotSuitOp.NO_OP]: '仅在本次运行记录（本次再遇到直接跳过）'
}

/** 详情页的「不合适」入口只在期望推荐 tab 出现；其它列表下 BOSS 标记无从下手 */
const MARK_OP_FALLBACK_NOTE = '当前列表没有「不合适」入口，已降级为本地标记'

const here = path.dirname(fileURLToPath(import.meta.url))
const defaultConfigPath = path.resolve(
  here,
  '..',
  '..',
  'geek-auto-start-chat-with-boss',
  'default-config-file',
  'boss.json'
)

export function resolveBossConfigPath() {
  // 模拟运行期间预览与 worker 共用同一份运行快照；配置页的改动只写 MOCK_BOSS_CONFIG，
  // 不能影响当次运行，也不能让预览标签与脚本判定对不上。
  const runOverride = simulationState.running ? process.env.MOCK_RUN_CONFIG?.trim() : ''
  const override = runOverride || process.env.MOCK_BOSS_CONFIG?.trim()
  if (override) return override
  return path.join(resolveRuntimeHome(), 'config', 'boss.json')
}

export function readBossConfig() {
  const configPath = resolveBossConfigPath()
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'))
  } catch {
    return JSON.parse(fs.readFileSync(defaultConfigPath, 'utf8'))
  }
}

function compileBlockRegExp(pattern) {
  if (typeof pattern !== 'string' || !pattern.trim()) return null
  try {
    return new RegExp(pattern, 'im')
  } catch {
    return null
  }
}

function hasMarkStrategy(strategy) {
  return (
    strategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS ||
    strategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
  )
}

function isAllJobScope(strategy) {
  return strategy === StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB
}

function values(value) {
  return Array.isArray(value) ? value.filter((it) => typeof it === 'string' && it.trim()) : []
}

function listMismatchCanOpenDetail(listItem, config, blockRegExp) {
  const expectCityList = values(config.expectCityList)
  const expectWorkExpList = values(config.expectWorkExpList)
  const salaryEnabled = isSalaryFilterDimensionEnabled({
    ...config,
    allowedTypes: config.expectSalaryTypeList
  })

  const cityMismatch =
    expectCityList.length > 0 &&
    hasMarkStrategy(config.expectCityNotMatchStrategy) &&
    isAllJobScope(config.strategyScopeOptionWhenMarkJobCityNotMatch) &&
    !expectCityList.includes(listItem.cityName)

  const workExpMismatch =
    expectWorkExpList.length > 0 &&
    hasMarkStrategy(config.expectWorkExpNotMatchStrategy) &&
    isAllJobScope(config.strategyScopeOptionWhenMarkJobWorkExpNotMatch) &&
    !matchesWorkExperience(listItem.jobExperience, expectWorkExpList)

  const salary = parseSalary(listItem.salaryDesc)
  const salaryType = resolveJobSalaryType(salary)
  const salaryMismatch =
    salaryEnabled &&
    salaryType !== null &&
    hasMarkStrategy(config.expectSalaryNotMatchStrategy) &&
    isAllJobScope(config.strategyScopeOptionWhenMarkSalaryNotMatch) &&
    !isSalarySuit({
      jobSalary: salary,
      expectLow: config.expectSalaryLow,
      expectHigh: config.expectSalaryHigh,
      calculateWay: config.expectSalaryCalculateWay,
      allowedTypes: config.expectSalaryTypeList,
      typeRangeSource: config
    })

  const companyMismatch =
    Boolean(blockRegExp) &&
    blockRegExp.test(listItem.brandName ?? '') &&
    hasMarkStrategy(config.blockCompanyNameRegMatchStrategy)

  return cityMismatch || workExpMismatch || salaryMismatch || companyMismatch
}

/** 正则按脚本口径匹配；未配置返回 null（页面不做高亮） */
function matchesPattern(text, pattern) {
  const source = typeof pattern === 'string' ? pattern : ''
  if (!source.trim()) return null
  try {
    return new RegExp(source, 'im').test(String(text ?? '').replace(/\n/g, ''))
  } catch {
    return false
  }
}

/**
 * 各字段的筛选命中结果，供页面做绿/红背景。
 *
 * `null` 表示该维度未配置，不做高亮；布尔值表示命中/不命中。
 * 与 previewRegexJob 的最终判定分开：AI 模式下也能展示这些确定性字段。
 */
function computeFieldMatches(job, config, { enableCompanyAllowList, expectCompanies, blockRegExp }) {
  const { listItem, detail } = job
  const expectCityList = values(config.expectCityList)
  const expectWorkExpList = values(config.expectWorkExpList)
  const salaryEnabled = isSalaryFilterDimensionEnabled({
    ...config,
    allowedTypes: config.expectSalaryTypeList
  })
  const allowlistMatched =
    !enableCompanyAllowList ||
    expectCompanies.some((name) =>
      String(listItem.brandName ?? '')
        .toLowerCase()
        .includes(name.toLowerCase())
    )
  const activeRange = Number(config.markAsNotActiveSelectedTimeRange) || 0
  const activeTimeDesc = detail.bossInfo?.activeTimeDesc

  return {
    jobName: matchesPattern(detail.jobInfo.jobName, config.expectJobNameRegExpStr),
    jobType: matchesPattern(detail.jobInfo.positionName, config.expectJobTypeRegExpStr),
    jobDesc: matchesPattern(detail.jobInfo.postDescription, config.expectJobDescRegExpStr),
    city: expectCityList.length ? expectCityList.includes(listItem.cityName) : null,
    experience: expectWorkExpList.length
      ? matchesWorkExperience(listItem.jobExperience, expectWorkExpList)
      : null,
    salary: (() => {
      if (!salaryEnabled) return null
      const jobSalary = parseSalary(listItem.salaryDesc)
      const type = resolveJobSalaryType(jobSalary)
      return (
        isSalaryTypeAllowed(type, config.expectSalaryTypeList) &&
        isSalarySuit({
          jobSalary,
          expectLow: config.expectSalaryLow,
          expectHigh: config.expectSalaryHigh,
          calculateWay: config.expectSalaryCalculateWay,
          allowedTypes: config.expectSalaryTypeList,
          typeRangeSource: config
        })
      )
    })(),
    companyAllow: enableCompanyAllowList ? allowlistMatched : null,
    companyBlock: blockRegExp ? blockRegExp.test(listItem.brandName ?? '') : null,
    // 没配活跃度筛选、或页面没给活跃文案时不判定（没有文本可高亮）
    active:
      activeRange > 0 && typeof activeTimeDesc === 'string' && activeTimeDesc.trim()
        ? !isBossNotActive(activeTimeDesc, activeRange)
        : null
  }
}

function previewRegexJob(
  job,
  config,
  { enableCompanyAllowList, expectCompanies, blockRegExp, fieldMatches, listMode }
) {
  const { listItem, detail } = job
  const evaluation = evaluateJobForRegexFilters({
    job: {
      companyName: listItem.brandName,
      jobName: detail.jobInfo.jobName,
      positionName: detail.jobInfo.positionName,
      postDescription: detail.jobInfo.postDescription,
      cityName: listItem.cityName,
      jobExperience: listItem.jobExperience,
      degreeName: listItem.degreeName,
      salaryDesc: listItem.salaryDesc,
      activeTimeDesc: detail.bossInfo.activeTimeDesc
    },
    config: {
      enableCompanyAllowList,
      expectCompanies,
      blockCompanyNameRegExpStr: config.blockCompanyNameRegExpStr,
      expectCityList: config.expectCityList,
      expectWorkExpList: config.expectWorkExpList,
      expectSalaryLow: config.expectSalaryLow,
      expectSalaryHigh: config.expectSalaryHigh,
      expectSalaryCalculateWay: config.expectSalaryCalculateWay,
      expectSalaryTypeList: config.expectSalaryTypeList,
      expectSalaryMonthYuanLow: config.expectSalaryMonthYuanLow,
      expectSalaryMonthYuanHigh: config.expectSalaryMonthYuanHigh,
      expectSalaryWeekYuanLow: config.expectSalaryWeekYuanLow,
      expectSalaryWeekYuanHigh: config.expectSalaryWeekYuanHigh,
      expectSalaryDayYuanLow: config.expectSalaryDayYuanLow,
      expectSalaryDayYuanHigh: config.expectSalaryDayYuanHigh,
      expectSalaryHourYuanLow: config.expectSalaryHourYuanLow,
      expectSalaryHourYuanHigh: config.expectSalaryHourYuanHigh,
      expectJobNameRegExpStr: config.expectJobNameRegExpStr,
      expectJobTypeRegExpStr: config.expectJobTypeRegExpStr,
      expectJobDescRegExpStr: config.expectJobDescRegExpStr,
      jobDetailRegExpMatchLogic: config.jobDetailRegExpMatchLogic,
      markAsNotActiveSelectedTimeRange: config.markAsNotActiveSelectedTimeRange
    }
  })

  const allowlistMatched = fieldMatches.companyAllow !== false

  // 与脚本 getTempTargetJobIndexToCheckDetail 的列表阶段条件一致：
  // 公司不在白名单时，只有能凭列表字段直接标记的职位才会点进详情。
  const willOpenDetail =
    allowlistMatched || listMismatchCanOpenDetail(listItem, config, blockRegExp)

  if (!willOpenDetail) {
    return {
      action: 'skip',
      willOpenDetail: false,
      markOp: null,
      reasons: evaluation.reasons
    }
  }

  const conditionMap = buildNotSuitConditionMap(
    evaluation.reasons.map((reason) => reason.code),
    {
      companyName: config.blockCompanyNameRegMatchStrategy,
      active: config.jobNotActiveStrategy,
      city: config.expectCityNotMatchStrategy,
      workExp: config.expectWorkExpNotMatchStrategy,
      jobDetail: config.jobNotMatchStrategy,
      salary: config.expectSalaryNotMatchStrategy,
    }
  )
  const markCondition = pickNotSuitMarkCondition(conditionMap)

  if (evaluation.matched) {
    return { action: 'chat', willOpenDetail: true, markOp: null, reasons: [] }
  }
  // pickNotSuitMarkCondition 会把 NO_OP 命中也选出来（脚本随后什么也不做）；
  // 只有真正的 BOSS / 本地标记才算「标记不合适」。
  const markOp = markCondition ? conditionMap[markCondition] : null
  if (markCondition && hasMarkStrategy(markOp)) {
    const markReasonCode = NOT_SUIT_CONDITION_REASON_MAP[markCondition]
    // 脚本的每个标记 handler 都按「当前详情页有没有 .not-suitable」兜底：
    // 推荐 / 搜索列表没有该入口，配置成 BOSS 标记时会降级为本地标记。
    const effectiveMarkOp =
      markOp === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS && listMode !== 'expect'
        ? MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
        : markOp
    return {
      action: 'mark',
      willOpenDetail: true,
      markOp: effectiveMarkOp,
      configuredMarkOp: markOp,
      markCondition,
      markConditionLabel: MARK_CONDITION_LABELS[markCondition] ?? markCondition,
      markReasonCode,
      markReasonLabel: MARK_REASON_LABELS[markReasonCode] ?? '',
      markOpLabel: MARK_OP_LABELS[effectiveMarkOp] ?? '',
      markOpFallbackNote: effectiveMarkOp === markOp ? null : MARK_OP_FALLBACK_NOTE,
      reasons: evaluation.reasons
    }
  }
  if (markCondition && markOp === MarkAsNotSuitOp.NO_OP) {
    const markReasonCode = NOT_SUIT_CONDITION_REASON_MAP[markCondition]
    return {
      action: 'skip',
      willOpenDetail: true,
      markOp,
      markCondition,
      markConditionLabel: MARK_CONDITION_LABELS[markCondition] ?? markCondition,
      markReasonCode,
      markReasonLabel: MARK_REASON_LABELS[markReasonCode] ?? '',
      markOpLabel: MARK_OP_LABELS[markOp],
      reasons: evaluation.reasons
    }
  }
  return {
    action: 'skip',
    willOpenDetail: true,
    markOp: null,
    reasons: evaluation.reasons
  }
}

/** AI 判定的原因类别 → 脚本里对应字段的标记策略 */
const AI_REASON_CONDITION_MAP = {
  company: 'companyName',
  active: 'active',
  city: 'city',
  experience: 'workExp',
  salary: 'salary',
  education: 'jobDetail',
  jobDetail: 'jobDetail',
  other: 'jobDetail'
}

function markStrategyOfCondition(config, condition) {
  switch (condition) {
    case 'companyName':
      return config.blockCompanyNameRegMatchStrategy
    case 'active':
      return config.jobNotActiveStrategy
    case 'city':
      return config.expectCityNotMatchStrategy
    case 'workExp':
      return config.expectWorkExpNotMatchStrategy
    case 'salary':
      return config.expectSalaryNotMatchStrategy
    case 'jobDetail':
    default:
      return config.jobNotMatchStrategy
  }
}

/**
 * AI 判定 → 卡片处置，口径与脚本一致：match 才开聊；mismatch 只有 Prompt 要求
 * 标记、且该原因对应字段的策略确实是 BOSS/本地标记时才进详情标记，否则原地
 * 跳过；unknown 不臆测，直接跳过。列表阶段 match 还要等详情复核，先不给处置。
 *
 * @returns {null | {action: 'chat'|'mark'|'skip', willOpenDetail: boolean|null, ...}}
 */
export function buildAiDisposition(state, config = readBossConfig(), listMode = 'expect') {
  const decision = state?.decision
  if (!decision) return null
  if (decision.status === 'match') {
    if (state.stage !== 'detail') return null
    return { action: 'chat', willOpenDetail: true, markOp: null, reasons: [] }
  }
  if (decision.status !== 'mismatch') {
    // 信息不足：详情阶段已经打开过详情，列表阶段直接跳过
    return { action: 'skip', willOpenDetail: state.stage === 'detail', markOp: null, reasons: [] }
  }

  const condition = AI_REASON_CONDITION_MAP[decision.reasonType] ?? 'jobDetail'
  const strategy = markStrategyOfCondition(config, condition)
  if (!decision.shouldMarkNotSuit || !hasMarkStrategy(strategy)) {
    return { action: 'skip', willOpenDetail: state.stage === 'detail', markOp: null, reasons: [] }
  }

  const effectiveMarkOp =
    strategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS && listMode !== 'expect'
      ? MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
      : strategy
  const markReasonCode = NOT_SUIT_CONDITION_REASON_MAP[condition]
  return {
    action: 'mark',
    willOpenDetail: true,
    markOp: effectiveMarkOp,
    configuredMarkOp: strategy,
    markCondition: condition,
    markConditionLabel: MARK_CONDITION_LABELS[condition] ?? condition,
    markReasonCode,
    markReasonLabel: MARK_REASON_LABELS[markReasonCode] ?? '',
    markOpLabel: MARK_OP_LABELS[effectiveMarkOp] ?? '',
    markOpFallbackNote: effectiveMarkOp === strategy ? null : MARK_OP_FALLBACK_NOTE,
    reasons: []
  }
}

/**
 * @param {Array<{listItem: object, detail: object}>} jobs
 * @param {object} [config]
 * @param {'recommend'|'expect'|'search'} [listMode] 当前页面所在的列表；
 *   只有期望推荐 tab 的详情页有「不合适」入口
 */
export function buildFilterPreview(jobs, config = readBossConfig(), listMode = 'expect') {
  const mode = config.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  const expectCompanies = values(config.expectCompanies)
  const enableCompanyAllowList =
    config.enableCompanyAllowList !== false && expectCompanies.length > 0
  const blockRegExp = compileBlockRegExp(config.blockCompanyNameRegExpStr)

  const filters = {
    mode,
    enableCompanyAllowList,
    expectCompanies,
    blockCompanyNameRegExpStr:
      typeof config.blockCompanyNameRegExpStr === 'string'
        ? config.blockCompanyNameRegExpStr
        : '',
    expectCityList: values(config.expectCityList),
    expectWorkExpList: values(config.expectWorkExpList),
    expectSalaryLow: config.expectSalaryLow ?? null,
    expectSalaryHigh: config.expectSalaryHigh ?? null,
    expectSalaryCalculateWay: config.expectSalaryCalculateWay ?? null,
    expectJobNameRegExpStr:
      typeof config.expectJobNameRegExpStr === 'string'
        ? config.expectJobNameRegExpStr
        : '',
    expectJobTypeRegExpStr:
      typeof config.expectJobTypeRegExpStr === 'string'
        ? config.expectJobTypeRegExpStr
        : '',
    expectJobDescRegExpStr:
      typeof config.expectJobDescRegExpStr === 'string'
        ? config.expectJobDescRegExpStr
        : ''
  }

  const previews = {}
  for (const job of jobs) {
    const jobId = job?.listItem?.encryptJobId
    if (!jobId) continue
    const fieldMatches = computeFieldMatches(job, config, {
      enableCompanyAllowList,
      expectCompanies,
      blockRegExp
    })
    if (mode === 'ai') {
      previews[jobId] = {
        action: 'unknown',
        willOpenDetail: null,
        markOp: null,
        reasons: [],
        fieldMatches
      }
      continue
    }
    previews[jobId] = {
      ...previewRegexJob(job, config, {
        enableCompanyAllowList,
        expectCompanies,
        blockRegExp,
        fieldMatches,
        listMode
      }),
      fieldMatches
    }
  }

  return { mode, filters, previews }
}
