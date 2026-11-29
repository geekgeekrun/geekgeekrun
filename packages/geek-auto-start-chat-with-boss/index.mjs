import {
  sleep,
  sleepWithRandomDelay
} from '@geekgeekrun/utils/sleep.mjs'

import fs from 'node:fs'
import { get__dirname } from '@geekgeekrun/utils/legacy-path.mjs';
import path from 'node:path';
import JSON5 from 'json5'
import { EventEmitter } from 'node:events'
import { initBrowser } from '@geekgeekrun/utils/playwright/init-browser.mjs'
import { setDomainLocalStorage } from '@geekgeekrun/utils/playwright/local-storage.mjs'
import { toAppCookieList, toPlaywrightCookieList } from '@geekgeekrun/utils/playwright/cookie.mjs'
import {
  createBrowserLaunchBackoff,
  launchWithBackoff,
  markBrowserLaunchInitialized,
  resolveBrowserLaunchRetryOptions
} from '@geekgeekrun/utils/browser-launch-backoff.mjs'
import { launchBrowserWithInitTest } from '@geekgeekrun/utils/browser-init-test.mjs'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

import { readConfigFile, writeStorageFile, ensureConfigFileExist, readStorageFile, ensureStorageFileExist } from './runtime-file-utils.mjs'
import { resolveBossSite } from './mock-site.mjs'
import { matchesWorkExperience } from './work-exp-filter.mjs'
import { resolveTraversalDelay } from './traversal-delay.mjs'
import {
  calculateTotalCombinations,
  combineFiltersWithConstraintsGenerator,
  checkAnyCombineBossRecommendFilterHasCondition,
  formatStaticCombineFilters,
} from './combineCalculator.mjs'
import { default as jobFilterConditions } from './internal-config/job-filter-conditions-20241002.json'
import { default as rawIndustryFilterExemption } from './internal-config/job-filter-industry-filter-exemption-20241002.json'
import { ChatStartupFrom } from '@geekgeekrun/sqlite-plugin/dist/entity/ChatStartupLog'
import {
  MarkAsNotSuitReason,
  MarkAsNotSuitOp,
  StrategyScopeOptionWhenMarkJobNotMatch,
  SalaryCalculateWay,
  JobDetailRegExpMatchLogic,
  JobSource,
  JobMatchMethod,
  CombineRecommendJobFilterType
} from '@geekgeekrun/sqlite-plugin/dist/enums'
import {
  activeDescList,
  RECOMMEND_JOB_ENTRY_SELECTOR,
  USER_SET_EXPECT_JOB_ENTRIES_SELECTOR,
  SEARCH_BOX_SELECTOR,
} from './constant.mjs'
import { parseSalary } from "@geekgeekrun/sqlite-plugin/dist/utils/parser"
import { waitForSageTimeOrJustContinue } from './sage-time.mjs'
import cityGroupData from './cityGroup.mjs'
import {
  isSalarySuit,
  isSalaryFilterDimensionEnabled,
  isAnySalaryRangeConfigured,
  resolveJobSalaryType
} from './salary-filter.mjs'
import { isBossNotActive } from './boss-activeness.mjs'
import { evaluateJobForRegexFilters } from './filter-evaluator.mjs'
import { buildFilterConditionSnapshot } from './filter-condition-snapshot.mjs'
import {
  LlmJobFilterError,
  detailReasonTypeToHandlerKey,
  listReasonTypeToHandlerKey,
  pickUnanalyzedJobs,
  pickUsableLlmConfig
} from './llm-job-filter.mjs'
import {
  createAiFilterVerificationCacheClient,
  isAiFilterVerificationCacheEnabled,
  sha256Hex
} from './ai-filter-verification-cache.mjs'
import { formatResumesForLlm } from './resume-markdown.mjs'
import {
  DEFAULT_LLM_LIST_BATCH_SIZE,
  classifyJobDetailWithCache,
  classifyJobListWithCache
} from './llm-job-filter-cache.mjs'
import { createNextJobListPageWaiter } from './job-list-page-waiter.mjs'
import {
  JOB_CURRENT_ITEM_FIELDS,
  JOB_DETAIL_BOSS_INFO_FIELDS,
  JOB_DETAIL_BRAND_COM_INFO_FIELDS,
  JOB_DETAIL_JOB_INFO_FIELDS,
  JOB_LIST_ITEM_FIELDS,
  readCurrentJobFromPage,
  readJobDetailFromPage,
  readJobListFromPage
} from './job-page-readers.mjs'
import { createSimulationProgressReporter } from './simulation-progress.mjs'
import {
  NOT_SUIT_CONDITION_REASON_MAP,
  buildNotSuitConditionMap,
  pickNotSuitMarkCondition,
  resolveNotSuitReasonCodes
} from './not-suit-reasons.mjs'
import {
  pickCityMismatchJobIds,
  pickSalaryTypeMismatchJobIds,
} from './job-prefilter.mjs'
const flattedCityList = []
;(cityGroupData?.zpData?.cityGroup ?? []).forEach(it => {
  const firstChar = it.firstChar
  it.cityList.forEach(city => {
    flattedCityList.push({
      ...city,
      firstChar
    })
  })
})

const jobFilterConditionsMapByCode = {}
Object.values(jobFilterConditions).forEach(arr => {
  arr.forEach(option => {
    jobFilterConditionsMapByCode[option.code] = option
  })
})

let industryFilterCursorIndex = 0;
const industryFilterExemption = JSON.parse(JSON.stringify(rawIndustryFilterExemption))
const industryFilterConditionsMapByIndex = {}
const industryFilterConditionsMapByCode = {}
const industryFilterConditionCodeToIndexMap = {}
industryFilterExemption.forEach(item => {
  if (!Array.isArray(item.subLevelModelList)) {
    return
  }
  item.subLevelModelList.forEach(option => {
    industryFilterConditionsMapByCode[option.code] = option
    industryFilterConditionsMapByIndex[industryFilterCursorIndex] = option
    industryFilterConditionCodeToIndexMap[option.code] = industryFilterCursorIndex
    industryFilterCursorIndex++
  })
})

ensureConfigFileExist()
ensureStorageFileExist()

const isUiDev = process.env.NODE_ENV === 'development'
export const autoStartChatEventBus = new EventEmitter()

/**
 * 浏览器会话由 Playwright 基座创建（Chromium）。
 * `browserContext` 是 cookie/localStorage 与页面生命周期的唯一入口。
 */
let browser
let browserContext
let page

/**
 * 浏览器**启动**失败的退避计数器 —— 模块级单例。
 *
 * 必须是单例：`mainLoop` 每轮都会调用一次，如果每次新建，计数每轮归零，
 * 退避就退化成「每次都是 5 秒」，与改动前一样。成功启动一次后 `launchWithBackoff`
 * 会自己 reset，所以「偶发失败一次」不会让后续一直等 60 秒。
 */
const browserLaunchBackoff = createBrowserLaunchBackoff(resolveBrowserLaunchRetryOptions())

/**
 * 退避用尽时的征询回调 —— 由 UI 侧的 worker 入口注册。
 *
 * 这个包活在「纯 Node」那一侧（`verify:worker-clean` 不许它 import electron），
 * 弹窗只能交给上层：worker 入口注册一个 `(info) => Promise<'continue'|'abort'>`，
 * 内部走 `requestMessageBox` 让守护进程派生独立 UI 进程。
 * 没注册（例如 CLI 链路）时不做征询，直接按 `BROWSER_LAUNCH_FAILED` 收场。
 */
let browserLaunchExhaustedHandler = null

/**
 * 注册「浏览器启动退避用尽」的征询回调。
 * @param {(info: { attempts: number, maxAttempts: number, elapsedMs: number, nextDelayMs: number, error: unknown }) => Promise<'continue'|'abort'> | null} handler
 */
export function setBrowserLaunchExhaustedHandler (handler) {
  browserLaunchExhaustedHandler = typeof handler === 'function' ? handler : null
}

/**
 * 起一次 Playwright Chromium 会话。
 *
 * 启动 + 初始化测试页是一个整体（15 秒总时限）：任一环节失败都抛出去交给退避。
 * Playwright 自己管理临时 profile；不再手工 `mkdtemp`，也不需要 `browser.process()`。
 */
async function launchBrowserOnce (executablePath) {
  return await launchBrowserWithInitTest({
    start: () =>
      initBrowser({
        browserType: 'chromium',
        headless: false,
        ...(executablePath ? { executablePath } : {}),
        launchOptions: {
          args: isUiDev ? ['--auto-open-devtools-for-tabs'] : []
        },
        contextOptions: {
          ignoreHTTPSErrors: true,
          viewport: { width: 1440, height: 900 - 140 }
        }
      }),
    openPage: ({ context }) => context.pages()[0] ?? context.newPage(),
    close: async ({ browser: launchedBrowser, context }) => {
      await context?.close().catch(() => void 0)
      await launchedBrowser?.close().catch(() => void 0)
    },
    onVerified: () => markBrowserLaunchInitialized()
  })
}

const targetCompanyList = (
  readConfigFile('boss.json').expectCompanies ?? []
).filter(it => !!it.trim());
const combineRecommendJobFilterType = readConfigFile('boss.json').combineRecommendJobFilterType ?? CombineRecommendJobFilterType.ANY_COMBINE

const anyCombineRecommendJobFilter = readConfigFile('boss.json').anyCombineRecommendJobFilter
const staticCombineRecommendJobFilterConditions = readConfigFile('boss.json').staticCombineRecommendJobFilterConditions ?? []
let isSkipEmptyConditionForCombineRecommendJobFilter = readConfigFile('boss.json').isSkipEmptyConditionForCombineRecommendJobFilter
if (!checkAnyCombineBossRecommendFilterHasCondition(anyCombineRecommendJobFilter)) {
  isSkipEmptyConditionForCombineRecommendJobFilter = false
}
const expectJobRegExpStr = readConfigFile('boss.json').expectJobRegExpStr
const jobNotMatchStrategy = readConfigFile('boss.json').jobNotMatchStrategy ?? MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS

const expectCityNotMatchStrategy = readConfigFile('boss.json').expectCityNotMatchStrategy ?? MarkAsNotSuitOp.NO_OP
const expectCityList = readConfigFile('boss.json').expectCityList ?? []

const strategyScopeOptionWhenMarkJobCityNotMatch = readConfigFile('boss.json').strategyScopeOptionWhenMarkJobCityNotMatch ?? StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB

// salary
const bossConfigForSalary = readConfigFile('boss.json')
const expectSalaryTypeList = bossConfigForSalary.expectSalaryTypeList
const expectSalaryLow = parseFloat(bossConfigForSalary.expectSalaryLow) || null
const expectSalaryHigh = parseFloat(bossConfigForSalary.expectSalaryHigh) || null
const expectSalaryCalculateWay =
  bossConfigForSalary.expectSalaryCalculateWay ?? SalaryCalculateWay.MONTH_SALARY
const expectSalaryMonthYuanLow = parseFloat(bossConfigForSalary.expectSalaryMonthYuanLow) || null
const expectSalaryMonthYuanHigh = parseFloat(bossConfigForSalary.expectSalaryMonthYuanHigh) || null
const expectSalaryWeekYuanLow = parseFloat(bossConfigForSalary.expectSalaryWeekYuanLow) || null
const expectSalaryWeekYuanHigh = parseFloat(bossConfigForSalary.expectSalaryWeekYuanHigh) || null
const expectSalaryDayYuanLow = parseFloat(bossConfigForSalary.expectSalaryDayYuanLow) || null
const expectSalaryDayYuanHigh = parseFloat(bossConfigForSalary.expectSalaryDayYuanHigh) || null
const expectSalaryHourYuanLow = parseFloat(bossConfigForSalary.expectSalaryHourYuanLow) || null
const expectSalaryHourYuanHigh = parseFloat(bossConfigForSalary.expectSalaryHourYuanHigh) || null
const expectSalaryNotMatchStrategy = bossConfigForSalary.expectSalaryNotMatchStrategy ?? MarkAsNotSuitOp.NO_OP
const salaryFilterConfig = {
  expectSalaryTypeList,
  expectSalaryLow,
  expectSalaryHigh,
  expectSalaryCalculateWay,
  expectSalaryMonthYuanLow,
  expectSalaryMonthYuanHigh,
  expectSalaryWeekYuanLow,
  expectSalaryWeekYuanHigh,
  expectSalaryDayYuanLow,
  expectSalaryDayYuanHigh,
  expectSalaryHourYuanLow,
  expectSalaryHourYuanHigh
}
const isSalaryFilterEnabled = isSalaryFilterDimensionEnabled({
  ...salaryFilterConfig,
  allowedTypes: expectSalaryTypeList
})
/** 城市预筛的旧口径：只看「有没有填薪资范围」，不把默认的类型白名单算进来 */
const isSalaryRangeFilterEnabled = isAnySalaryRangeConfigured({
  ...salaryFilterConfig,
  allowedTypes: expectSalaryTypeList
})
const strategyScopeOptionWhenMarkSalaryNotMatch = bossConfigForSalary.strategyScopeOptionWhenMarkSalaryNotMatch ?? StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB

// work exp
// 在校生 -> x天/周 x个月，应届生 -> 在校/应届，其余按文案精确匹配。
const expectWorkExpList = readConfigFile('boss.json').expectWorkExpList ?? []

const expectWorkExpNotMatchStrategy = readConfigFile('boss.json').expectWorkExpNotMatchStrategy ?? MarkAsNotSuitOp.NO_OP
const strategyScopeOptionWhenMarkJobWorkExpNotMatch = readConfigFile('boss.json').strategyScopeOptionWhenMarkJobWorkExpNotMatch ?? StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB

let jobDetailRegExpMatchLogic =
  readConfigFile('boss.json').jobDetailRegExpMatchLogic ?? JobDetailRegExpMatchLogic.EVERY

const markAsNotActiveSelectedTimeRange = (() => {
  let n = readConfigFile('boss.json').markAsNotActiveSelectedTimeRange
  if (
    typeof n !== 'number' || isNaN(parseInt(n)) || n >= activeDescList.length || n < 0
  ) {
    n = 7
  }
  return n
})()
const jobNotActiveStrategy = (() => {
  let value = readConfigFile('boss.json').jobNotActiveStrategy ?? MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
  if (markAsNotActiveSelectedTimeRange === 0) {
    value = MarkAsNotSuitOp.NO_OP
  }
  return value
})()

let {
  expectJobNameRegExpStr,
  expectJobTypeRegExpStr,
  expectJobDescRegExpStr,
} = readConfigFile('boss.json')
if (
  expectJobRegExpStr &&
  !expectJobNameRegExpStr &&
  !expectJobTypeRegExpStr &&
  !expectJobDescRegExpStr
) {
  expectJobNameRegExpStr = expectJobRegExpStr
  expectJobTypeRegExpStr = expectJobRegExpStr
  expectJobDescRegExpStr = expectJobRegExpStr
}

if (
  [
    expectJobNameRegExpStr,
    expectJobTypeRegExpStr,
    expectJobDescRegExpStr,
  ].map(it => Boolean(it?.trim())).every(it => !it)
) {
  jobDetailRegExpMatchLogic = JobDetailRegExpMatchLogic.EVERY
}

let {
  jobSourceList
} = readConfigFile('boss.json')
const normalizedJobSource = []
const addedSourceSet = new Set()
for (const source of (jobSourceList ?? [])) {
  if (addedSourceSet.has(source.type)) {
    continue
  }
  if (!source?.enabled) {
    continue
  }
  if (source.type === 'search') {
    for (const searchOption of (source.children ?? [])) {
      if (!searchOption.enabled || !searchOption.keyword?.trim()) {
        continue
      }
      const key = [
        source.type,
        searchOption.keyword.trim()
      ].join('__')
      if (addedSourceSet.has(key)) {
        continue
      }
      normalizedJobSource.push({
        type: 'search',
        keyword: searchOption.keyword.trim()
      })
      addedSourceSet.add(key)
    }
    addedSourceSet.add(source.type)
  }
  else {
    normalizedJobSource.push({
      type: source.type,
    })
    addedSourceSet.add(source.type)
  }
}
if (!normalizedJobSource?.length) {
  normalizedJobSource.push({
    type: 'expect'
  })
}
/**
 * 站点根。默认是真实 BOSS 直聘；`GEEKGEEKRUN_MOCK_BOSS_URL` 指向本仓库
 * `packages/mock-boss-site` 时，所有页面导航与接口等待都切到本地 mock。
 */
const bossSite = resolveBossSite()
const localStoragePageUrl = bossSite.pageUrl('/desktop/')
const recommendJobPageUrl = bossSite.pageUrl('/web/geek/jobs')

const expectCompanySet = new Set(targetCompanyList)
const enableCompanyAllowList = Boolean(expectCompanySet.size)
const blockCompanyNameRegExpStr =
  readConfigFile('boss.json').blockCompanyNameRegExpStr ?? ''
const blockCompanyNameRegExp = (() => {
  if (!blockCompanyNameRegExpStr?.trim()) {
    return null
  }
  try {
    return new RegExp(blockCompanyNameRegExpStr, 'im')
  }
  catch {
    return null
  }
})()
const blockCompanyNameRegMatchStrategy = readConfigFile('boss.json').blockCompanyNameRegMatchStrategy ?? MarkAsNotSuitOp.NO_OP

/**
 * AI 职位筛选。
 *
 * `jobFilterMatchType === 'ai'` 且 Prompt 非空时启用。启用后由大模型全权判定
 * 列表/详情，现有正则与城市/薪资/经验条件不参与（配置仍保留，切回 regex 即恢复）。
 * 配置检查在 worker 入口 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 里做——这里只负责使用。
 */
const bossConfigForLlm = readConfigFile('boss.json') ?? {}
const jobFilterMatchType =
  bossConfigForLlm.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
const jobFilterLlmPrompt = typeof bossConfigForLlm.jobFilterLlmPrompt === 'string'
  ? bossConfigForLlm.jobFilterLlmPrompt.trim()
  : ''
const isLlmJobFilterEnabled =
  jobFilterMatchType === 'ai' && jobFilterLlmPrompt.length > 0

/**
 * 勾选「使用简历进行匹配」时，携带所有「已启用」简历（enabled 缺省为 true）。
 *
 * 读文件刻意不用 `readConfigFile()`：它在 JSON 损坏时会删除文件。这里读失败
 * 就当作「没有简历」，真正的启动门槛由 worker 入口 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`
 * 预检（勾选时至少一份已启用且有效，否则弹窗终止）。
 */
const jobFilterUseResumeRequested = bossConfigForLlm.jobFilterUseResume === true
const jobFilterResumeMarkdown = (() => {
  if (!jobFilterUseResumeRequested) return ''
  try {
    const raw = fs.readFileSync(
      path.join(getRuntimeFolderPath(), 'config', 'resumes.json'),
      'utf-8'
    )
    const list = JSON.parse(raw)
    // formatResumesForLlm 会过滤停用与无效简历；没有有效简历时返回 ''
    return formatResumesForLlm(Array.isArray(list) ? list : [])
  } catch {
    return ''
  }
})()
// 勾选但没有任何有效简历时，本次实际按「不带简历」匹配；快照也记录为 false，避免误导
const jobFilterUseResume =
  jobFilterUseResumeRequested && jobFilterResumeMarkdown.length > 0
const jobFilterResumeHash = jobFilterResumeMarkdown
  ? sha256Hex(jobFilterResumeMarkdown)
  : ''

const llmJobFilterConfig = isLlmJobFilterEnabled
  ? pickUsableLlmConfig(readConfigFile('llm.json'))
  : null
/**
 * 验证缓存只在模拟运行时开启（由 UI 主进程注入），真实运行保持现状。
 * 缓存不是业务数据，客户端自行绕过 dry-run 的业务写入守卫。
 */
const isAiFilterVerificationCacheOn = isAiFilterVerificationCacheEnabled()
const aiFilterVerificationCacheClient = isAiFilterVerificationCacheOn
  ? createAiFilterVerificationCacheClient()
  : null
/**
 * 模拟运行的只读进度上报。未注入 `GEEKGEEKRUN_SIMULATION_PROGRESS_URL`
 * （真实运行）时它不会发任何请求。
 */
const simulationProgress = createSimulationProgressReporter()

/**
 * 本次运行的筛选条件快照。配置在 worker 启动时读入后不再变化，所以只构建一次；
 * 每次标记都把同一个对象随 payload 发给 daemon，由 daemon 规范化 + 按内容去重。
 */
const filterConditionSnapshot = buildFilterConditionSnapshot({
  jobFilterMatchType,
  jobFilterLlmPrompt,
  jobFilterUseResume,
  jobFilterResumeHash,
  normalizedJobSource,
  expectJobNameRegExpStr,
  expectJobTypeRegExpStr,
  expectJobDescRegExpStr,
  expectJobRegExpStr,
  jobDetailRegExpMatchLogic,
  jobNotMatchStrategy,
  expectCityList,
  expectCityNotMatchStrategy,
  strategyScopeOptionWhenMarkJobCityNotMatch,
  expectSalaryTypeList,
  expectSalaryLow,
  expectSalaryHigh,
  expectSalaryCalculateWay,
  expectSalaryMonthYuanLow,
  expectSalaryMonthYuanHigh,
  expectSalaryWeekYuanLow,
  expectSalaryWeekYuanHigh,
  expectSalaryDayYuanLow,
  expectSalaryDayYuanHigh,
  expectSalaryHourYuanLow,
  expectSalaryHourYuanHigh,
  isSalaryFilterEnabled,
  expectSalaryNotMatchStrategy,
  strategyScopeOptionWhenMarkSalaryNotMatch,
  expectWorkExpList,
  expectWorkExpNotMatchStrategy,
  strategyScopeOptionWhenMarkJobWorkExpNotMatch,
  targetCompanyList,
  enableCompanyAllowList,
  blockCompanyNameRegExpStr,
  blockCompanyNameRegMatchStrategy,
  markAsNotActiveSelectedTimeRange,
  activeTimeRangeText: activeDescList[markAsNotActiveSelectedTimeRange] ?? null,
  jobNotActiveStrategy,
  combineRecommendJobFilterType,
  anyCombineRecommendJobFilter,
  staticCombineRecommendJobFilterConditions,
  isSkipEmptyConditionForCombineRecommendJobFilter
})

const blockBossNotNewChat = new Set()
const blockBossNotActive = new Set()
const blockJobNotSuit = new Set()

/** AI 列表判定缓存：jobId -> { status, reasonType, matchScore, explain, reason, shouldMarkNotSuit } */
const llmListDecisionByJobId = new Map()
/** 已送给模型做过列表判定的岗位，列表增长时不重复请求 */
const llmListAnalyzedJobIds = new Set()
/** 已判定为跳过（unknown / 不标记）的岗位，避免每轮重复判定 */
const llmListSkippedJobIds = new Set()

/**
 * 把一次 AI 判定落库，返回记录 id。
 *
 * 落库失败只打日志、返回 null——记录缺失不能挡住开聊或标记主流程。
 */
async function saveLlmMatchRecord(hooks, encryptJobId, decision) {
  if (!encryptJobId || !decision || decision.status === 'unknown') return null
  const matchContext = {
    encryptJobId,
    matchScore: decision.matchScore,
    explain: decision.explain,
    reason: decision.reason,
    thinkingContent: decision.thinkingContent
  }
  try {
    await hooks.jobMatchedWithLlm?.promise(matchContext)
    return typeof matchContext.aiMatchRecordId === 'number'
      ? matchContext.aiMatchRecordId
      : null
  } catch (err) {
    console.log('[llm-job-filter] AI 匹配记录保存失败', err)
    return null
  }
}

/**
 * 列表页评估不落库，但模型响应要留档：按 JSONL 追加到运行时目录的
 * `log/llm-job-filter.log`。写入失败只打日志，不影响筛选。
 */
function logLlmListEvaluation({ payload, rawContent, thinkingContent, decisions }, jobs) {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    stage: 'list',
    model: llmJobFilterConfig?.model ?? '',
    jobCount: jobs.length,
    jobs: jobs.map((job, index) => ({
      index,
      encryptJobId: job.encryptJobId ?? '',
      company: job.brandName ?? job.companyName ?? '',
      jobName: job.jobName ?? job.positionName ?? ''
    })),
    payload,
    thinkingContent,
    rawContent,
    decisions: decisions.map((decision, index) => ({
      index,
      status: decision.status,
      reasonType: decision.reasonType,
      matchScore: decision.matchScore,
      explain: decision.explain,
      reason: decision.reason,
      shouldMarkNotSuit: decision.shouldMarkNotSuit
    }))
  })
  try {
    const logDir = path.join(getRuntimeFolderPath(), 'log')
    fs.mkdirSync(logDir, { recursive: true })
    fs.appendFileSync(path.join(logDir, 'llm-job-filter.log'), `${line}\n`)
  } catch (err) {
    console.log('[llm-job-filter] 列表评估日志写入失败', err)
  }
}

function isMarkableNotSuitStrategy(strategy) {
  return strategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS ||
    strategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
}

/** 列表原因类别 -> 对应字段的现有策略 */
function getLlmListNotMatchStrategy(reasonType) {
  switch (reasonType) {
    case 'company':
      return blockCompanyNameRegMatchStrategy
    case 'city':
      return expectCityNotMatchStrategy
    case 'experience':
      return expectWorkExpNotMatchStrategy
    case 'salary':
      return expectSalaryNotMatchStrategy
    case 'education':
    case 'other':
    default:
      return jobNotMatchStrategy
  }
}

/**
 * 给当前列表做一次 AI 判定——只发尚未分析过的职位。
 *
 * 列表随下滚不断增长，已判定过的职位结果缓存在 `llmListDecisionByJobId`，
 * 不再重复送给模型（省 token）。失败会由 `classifyJobListWithLlm` 重试 2 次
 * 后抛 `LlmJobFilterError`，由 worker 终止任务并弹窗。
 */
async function classifyLlmListJobs(jobs, hooks) {
  if (!isLlmJobFilterEnabled) return
  simulationProgress.discover(jobs.map((job) => job.encryptJobId))
  const pendingJobs = pickUnanalyzedJobs(jobs, llmListAnalyzedJobIds)
  if (pendingJobs.length === 0) return
  if (!llmJobFilterConfig) {
    throw new LlmJobFilterError('没有可用的大语言模型配置，无法执行 AI 职位筛选')
  }
  const listBatchCount = Math.ceil(pendingJobs.length / DEFAULT_LLM_LIST_BATCH_SIZE)
  console.log(
    `[llm-job-filter] 列表判定：${pendingJobs.length} 个未分析职位（列表共 ${jobs.length} 个），分 ${listBatchCount} 批`
  )
  await waitForSageTimeOrJustContinue({ tag: 'beforeLlmListFilter', hooks })
  const pendingJobIds = pendingJobs.map((job) => job.encryptJobId)
  simulationProgress.startList(pendingJobIds)
  let listResult
  try {
    listResult = await classifyJobListWithCache({
      llmConfig: llmJobFilterConfig,
      prompt: jobFilterLlmPrompt,
      resumeMarkdown: jobFilterResumeMarkdown,
      jobs: pendingJobs,
      cacheClient: aiFilterVerificationCacheClient,
      cacheEnabled: isAiFilterVerificationCacheOn,
      onResponse: (response) =>
        logLlmListEvaluation(response, response.jobs ?? pendingJobs)
    })
  } catch (err) {
    simulationProgress.abortList(pendingJobIds)
    throw err
  }
  const { decisions, cachedCount, requestedCount, sources } = listResult
  simulationProgress.finishList(
    pendingJobs.map((job, index) => ({
      jobId: job.encryptJobId,
      decision: decisions[index],
      source: sources?.[index]
    }))
  )
  if (isAiFilterVerificationCacheOn) {
    console.log(
      `[llm-job-filter] 列表判定完成：缓存命中 ${cachedCount}，请求模型 ${requestedCount}`
    )
  }
  for (let index = 0; index < pendingJobs.length; index += 1) {
    const job = pendingJobs[index]
    llmListAnalyzedJobIds.add(job.encryptJobId)
    llmListDecisionByJobId.set(job.encryptJobId, decisions[index])
    // 列表页判定只是「要不要进详情」的粗筛，不落库；无论 match 还是 mismatch，
    // AI 匹配记录都只在详情阶段、由最终判定产生。
  }
}

async function markJobAsNotSuitInRecommendPage (reasonCode) {
  /**
   * @type {{chosenReasonInUi?: { code: number, text: string}}}
   */
  const result = {}
  const notSuitableFeedbackButtonProxy = await page.$('.job-detail-box .job-detail-operate .not-suitable')
  if (notSuitableFeedbackButtonProxy) {
    await notSuitableFeedbackButtonProxy.evaluate(el => {
      el.scrollIntoView({
        block: 'center'
      })
    })
    await sleep(200)
    // 监听必须在点击之前挂：mock 站点的响应是 120ms 级，点击后再挂会错过
    const reasonsResponsePromise = page.waitForResponse(
      response => {
        if (
          bossSite.isUrl(response.url(), '/wapi/zpgeek/negativefeedback/reasons.json')
        ) {
          return true
        }
        return false
      }
    )
    await notSuitableFeedbackButtonProxy.click()
    const rawReasonResData = (await (await reasonsResponsePromise).json())?.zpData?.result ?? [];
    const reasonCodeToTextMap = await readStorageFile('job-not-suit-reason-code-to-text-cache.json')
    for(const it of rawReasonResData) {
      reasonCodeToTextMap[it.code] = it.text?.content ?? ''
    }
    await writeStorageFile('job-not-suit-reason-code-to-text-cache.json', reasonCodeToTextMap)
    await sleepWithRandomDelay(2000)
    const chooseReasonDialogProxy = await(async() => {
      const alls = await page.$$('.zp-dialog-wrap.zp-feedback-dialog')
      return alls?.[alls.length - 1]
    })()
    let isOptionChosen = false
    if (chooseReasonDialogProxy) {
      switch (reasonCode) {
        case MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT: {
          const opProxy = (await chooseReasonDialogProxy.$(`.zp-type-item[title*="公司"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="面试过/入职过"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="重复推荐"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title*="距离"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title*="薪资"]`))
          if (opProxy) {
            await opProxy.click()
            isOptionChosen = true
          }
          break
        }
        case MarkAsNotSuitReason.BOSS_INACTIVE: {
          const opProxy = (await chooseReasonDialogProxy.$(`.zp-type-item[title="BOSS活跃度低"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="职位停招/招满"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="面试过/入职过"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="重复推荐"]`))
          if (opProxy) {
            await opProxy.click()
            isOptionChosen = true
          }
          break
        }
        case MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT:
        case MarkAsNotSuitReason.JOB_CITY_NOT_SUIT: {
          const opProxy = (await chooseReasonDialogProxy.$(`.zp-type-item[title$="城市"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title*="距离"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title*="公司"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="面试过/入职过"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="重复推荐"]`))
          if (opProxy) {
            await opProxy.click()
            isOptionChosen = true
          }
          break
        }
        case MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT: {
          const opProxy = (await chooseReasonDialogProxy.$(`.zp-type-item[title*="薪资"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title$="城市"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title*="距离"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title*="公司"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="面试过/入职过"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="重复推荐"]`))
          if (opProxy) {
            await opProxy.click()
            isOptionChosen = true
          }
          break
        }
        case MarkAsNotSuitReason.JOB_NOT_SUIT:
        default: {
          const opProxy = (await chooseReasonDialogProxy.$(`.zp-type-item[title$="职位"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="面试过/入职过"]`))
            ?? (await chooseReasonDialogProxy.$(`.zp-type-item[title="重复推荐"]`))
          if (opProxy) {
            await opProxy.click()
            isOptionChosen = true
          }
          break
        }
      }

      if (isOptionChosen) {
        await sleepWithRandomDelay(1500)
        const confirmButtonProxy = await chooseReasonDialogProxy.$(`.zp-dialog-footer .zp-btn.zp-btn-sure`)
        const saveResponsePromise = page.waitForResponse(
          response => {
            if (
              bossSite.isUrl(response.url(), '/wapi/zpgeek/negativefeedback/save.json')
            ) {
              return true
            }
            return false
          }
        )
        await confirmButtonProxy.click()
        const response = await saveResponsePromise
        /**
         * scene=4&code=41&feedbackReason=&securityId=
         */
        const requestBody = response.request().postData()
        const chosenCode = Number(new URLSearchParams(requestBody).get('code'))
        if (chosenCode) {
          result.chosenReasonInUi = {
            code: chosenCode,
            text: reasonCodeToTextMap[chosenCode]
          }
        }
      } else {
        const cancelButtonProxy = await chooseReasonDialogProxy.$(`.zp-close`)
        await cancelButtonProxy.click()
      }

      await sleepWithRandomDelay(2500)
    }
  }
  return result
}

async function setFilterCondition (selectedFilters) {
  const {
    cityList = [],
    salaryList = [],
    experienceList = [],
    degreeList = [],
    scaleList = [],
    industryList = []
  } = selectedFilters

  const placeholderTexts = ['城市', '薪资待遇', '工作经验', '学历要求', '公司行业', '公司规模']
  const optionKaPrefixes = ['switch_city_dialog_open', 'sel-job-rec-salary-', 'sel-job-rec-exp-', 'sel-job-rec-degree-', 'sel-industry-', 'sel-job-rec-scale-']
  const conditionArr = [cityList, salaryList, experienceList, degreeList, industryList, scaleList]

  console.log('current filter condition----')
  for (let i = 0; i < placeholderTexts.length; i++) {
    const text = placeholderTexts[i]
    const condition = conditionArr[i]
    console.log(`${text}：`, condition.length === 0 ? '不限' : condition.map(code => {
      if (text === '公司行业') {
        return industryFilterConditionsMapByCode[code]?.name ?? code
      } else {
        return jobFilterConditionsMapByCode[code]?.name ?? code
      }
    }).join('，'))
  }
  console.log('----------------------------')
  for(let i = 0; i < placeholderTexts.length; i++) {
    const placeholderText = placeholderTexts[i]
    const filterDropdownProxy = await (async () => {
      const jsHandle = (await page.evaluateHandle((placeholderText) => {
        if (placeholderText === '城市') {
          return document.querySelector('.page-jobs-main .filter-condition-inner [ka="switch_city_dialog_open"]')
        }
        else {
          const filterBar = document.querySelector('.page-jobs-main .filter-condition-inner')
          const dropdownEntry = filterBar.__vue__.$children.find(it => it.placeholder === placeholderText)
          return dropdownEntry?.$el
        }
      }, placeholderText))?.asElement();
      return jsHandle
    })()
    if (!filterDropdownProxy) {
      continue
    }

    const currentFilterConditions = conditionArr[i];
    const filterDropdownCssList = await filterDropdownProxy.evaluate(el => Array.from(el.classList));
    if (placeholderText === '城市') {
      const onPageSelectedCity = filterDropdownCssList.includes('active') ? (await filterDropdownProxy.evaluate(el => el.textContent.trim())) : null
      if (!onPageSelectedCity && !currentFilterConditions.length) {
        continue
      } else if (onPageSelectedCity === (currentFilterConditions[0] ?? null)) {
        continue
      } else {
        if (!currentFilterConditions.length) {
          const clearButtonHandle = await page.$(`.page-jobs-main .filter-condition-inner [ka="empty-filter"]`)
          await clearButtonHandle.click()
        }
        else {
          await filterDropdownProxy?.click()
          await page.waitForFunction(() => {
            const dialogEl = document.querySelector('.city-select-dialog')
            return dialogEl && window.getComputedStyle(dialogEl).display !== 'none'
          })
          const citySelectWrapperProxy = await page.waitForSelector('.city-select-wrapper')
          let targetCityElJsHandle = (await page.evaluateHandle((cityName) => {
            const targetCityEl = [...document.querySelectorAll('.city-select-dialog .city-select-wrapper ul.city-list-hot li')].find(it => it.textContent.trim() === cityName) ?? null
            return targetCityEl
          }, currentFilterConditions[0]))?.asElement()
          if (!targetCityElJsHandle) {
            const targetCityItem = flattedCityList.find(it => it.name === currentFilterConditions[0])
            if (!targetCityItem) {
              // unexpected condition
              continue
            }
            const firstChar = targetCityItem.firstChar
            const targetCityCharListEntryHandle = await page.$(`xpath=//*[contains(@class, "city-select-dialog")]//*[contains(@class, "city-select-wrapper")]//ul[contains(@class, "city-char-list")]//li[contains(text(), '${firstChar.toUpperCase()}')]`)
            await targetCityCharListEntryHandle.click()
            targetCityElJsHandle = (await page.evaluateHandle((cityName) => {
              const targetCityEl = [...document.querySelectorAll('.city-select-dialog .city-select-wrapper .list-select-list a')].find(it => it.textContent.trim() === cityName) ?? null
              return targetCityEl
            }, currentFilterConditions[0]))?.asElement()
          }
          if (!targetCityElJsHandle) {
            // unexpected condition
            continue
          }
          await targetCityElJsHandle.click()
          await sleep(1000)
        }
      }
    }
    else {
      if (!filterDropdownCssList.includes('is-select') && !currentFilterConditions.length) {
        continue
      } else {
        await filterDropdownProxy.scrollIntoViewIfNeeded()
        const filterDropdownElBBox = await filterDropdownProxy.boundingBox()
        await page.mouse.move(
          filterDropdownElBBox.x + filterDropdownElBBox.width / 2,
          filterDropdownElBBox.y + filterDropdownElBBox.height / 2,
        )
        await sleepWithRandomDelay(500)

        const optionKaPrefix = optionKaPrefixes[i]
        if (!currentFilterConditions.length) {
          if (placeholderText === '公司行业') {
            const activeOptionElAtCurrentFilterProxyList = await page.$$(`.page-jobs-main .filter-condition-inner .active[ka^="${optionKaPrefix}"]`)
            for (const it of activeOptionElAtCurrentFilterProxyList) {
              await it.click()
            }
          } else {
            // select 不限 immediately
            const buxianOptionElProxy = await page.$(`.page-jobs-main .filter-condition-inner [ka="${optionKaPrefix}${0}"]`)
            await buxianOptionElProxy.click()
          }
        } else {
          //#region uncheck options perviously checked but not existed in current filter.
          const activeOptionElAtCurrentFilterProxyList = await page.$$(`.page-jobs-main .filter-condition-inner .active[ka^="${optionKaPrefix}"]`)
          const activeOptionValues = (await Promise.all(
            activeOptionElAtCurrentFilterProxyList.map(elProxy => {
              return elProxy.evaluate((el) => {
                return el.getAttribute('ka')
              })
            })
          )).map(it => it.replace(optionKaPrefix, '')).map(Number)
          if (placeholderText !== '薪资待遇') {
            for(let i = 0; i < activeOptionValues.length; i++) {
              let activeValue
              if (placeholderText === '公司行业') {
                activeValue = industryFilterConditionsMapByIndex[activeOptionValues[i]]?.code
              } else {
                activeValue = activeOptionValues[i]
              }
              const activeOptionElProxy = activeOptionElAtCurrentFilterProxyList[i]
              if (!currentFilterConditions.includes(activeValue)) {
                await activeOptionElProxy.click()
              }
            }
          }
          //#endregion
          //#region only click the one which we need check, don't change already checked.
          const conditionToCheck = currentFilterConditions.filter(it => {
            if (placeholderText === '公司行业') {
              return !activeOptionValues.map(value => industryFilterConditionsMapByIndex[value].code).includes(it);
            } else {
              return !activeOptionValues.includes(it)
            }
          })
          for(let j = 0; j < conditionToCheck.length; j++) {
            let optionValue
            if (placeholderText === '公司行业') {
              optionValue = industryFilterConditionCodeToIndexMap[conditionToCheck[j]]
            } else {
              optionValue = conditionToCheck[j]
            }
            await sleepWithRandomDelay(500)
            await filterDropdownProxy.scrollIntoViewIfNeeded()
            const filterDropdownElBBox = await filterDropdownProxy.boundingBox()
            await page.mouse.move(
              filterDropdownElBBox.x + filterDropdownElBBox.width / 2,
              filterDropdownElBBox.y + filterDropdownElBBox.height / 2,
            )
            await sleepWithRandomDelay(500)
            const optionElProxy = await page.$(`.page-jobs-main .filter-condition-inner [ka="${optionKaPrefix}${optionValue}"]`)
            if (!optionElProxy) {
              continue;
            }
            await optionElProxy.click()
          }
          //#endregion
          //#region move out dropdown entry to make dropdown hidden
          const navBarLogoElProxy = await page.$(`[ka="header-home-logo"]`)
          if (navBarLogoElProxy) {
            const navBarLogoElBBox = await navBarLogoElProxy.boundingBox()
            await page.mouse.move(
              navBarLogoElBBox.x + navBarLogoElBBox.width / 2,
              navBarLogoElBBox.y + navBarLogoElBBox.height / 2,
            )
          }
          //#endregion
        }
        await sleepWithRandomDelay(500)
      }
    }
  }
}

async function toRecommendPage (hooks) {
  let userInfoPromise = page.waitForResponse((response) => {
      if (bossSite.isUrl(response.url(), '/wapi/zpuser/wap/getUserInfo.json')) {
        return true
      }
      return false
    }, { timeout: 120 * 1000 }).then((res) => {
      return res.json()
    })
  page.goto(recommendJobPageUrl, { timeout: 1 * 1000 }).catch(e => { void e })
  await sleep(3000)
  await page.waitForFunction(() => {
    return document.readyState === 'complete'
  }, null, { timeout: 120 * 1000 })
  if (
    bossSite.isSamePage(page.url(), '/web/common/403.html') ||
    bossSite.isSamePage(page.url(), '/web/common/error.html')
  ) {
    throw new Error("ACCESS_IS_DENIED")
  }

  await page.waitForFunction(({ recommendJobPageUrl }) => {
    return location.href.startsWith(recommendJobPageUrl) && document.readyState === 'complete'
  }, { recommendJobPageUrl })

  hooks.pageLoaded?.call()

  let userInfoResponse = await userInfoPromise
  await hooks.userInfoResponse?.promise({ userInfoResponse, browser })
  if (userInfoResponse?.code !== 0) {
    autoStartChatEventBus.emit('LOGIN_STATUS_INVALID', {
      userInfoResponse
    })
    writeStorageFile('boss-cookies.json', [])
    throw new Error("LOGIN_STATUS_INVALID")
  } else {
    await storeStorage(page).catch(() => void 0)
  }

  const computedSourceList = []
  for (const source of normalizedJobSource) {
    switch (source.type) {
      case 'recommend': {
        computedSourceList.push({
          type: source.type,
          selector: RECOMMEND_JOB_ENTRY_SELECTOR,
          async getIsCurrentActiveSource () {
            return await page.evaluate(
              ({ RECOMMEND_JOB_ENTRY_SELECTOR }) => {
                return document.querySelector(RECOMMEND_JOB_ENTRY_SELECTOR).classList.contains('active')
              }, {
                RECOMMEND_JOB_ENTRY_SELECTOR
              }
            )
          },
          async setToActiveSource() {
            // not first navigation and should choose a job (except job)
            // click first expect job
            const expectJobTabHandler = await page.$(RECOMMEND_JOB_ENTRY_SELECTOR)
            await expectJobTabHandler.click() // switch to first condition
          }
        })
        continue
      }
      case 'expect': {
        await page.waitForSelector(USER_SET_EXPECT_JOB_ENTRIES_SELECTOR)
        const allExpectJobEntryHandles = await page.$$(USER_SET_EXPECT_JOB_ENTRIES_SELECTOR)
        allExpectJobEntryHandles.forEach((it, index) => {
          computedSourceList.push({
            type: source.type,
            selector: `${USER_SET_EXPECT_JOB_ENTRIES_SELECTOR}:nth-child(${index + 1})`,
            async getIsCurrentActiveSource () {
              return await page.evaluate(
                ({
                  USER_SET_EXPECT_JOB_ENTRIES_SELECTOR,
                  index
                }) => {
                  return document.querySelector(`${USER_SET_EXPECT_JOB_ENTRIES_SELECTOR}:nth-child(${index + 1})`).classList.contains('active')
                }, {
                  USER_SET_EXPECT_JOB_ENTRIES_SELECTOR,
                  index
                }
              )
            },
            async setToActiveSource() {
              // not first navigation and should choose a job (except job)
              // click first expect job
              const expectJobTabHandler = await page.$(`${USER_SET_EXPECT_JOB_ENTRIES_SELECTOR}:nth-child(${index + 1})`)
              await expectJobTabHandler.click() // switch to first condition
            }
          })
        })
        break
      }
      case 'search': {
        computedSourceList.push({
          type: source.type,
          async getIsCurrentActiveSource () {
            const elHandle = await page.$(`.page-jobs-main`)
            const currentKeyWord = await elHandle?.evaluate((el) => {
              return el?.__vue__?.formData?.query
            })
            if (!currentKeyWord) {
              return false
            }
            return currentKeyWord === source.keyword
          },
          async setToActiveSource() {
            await page.waitForSelector(SEARCH_BOX_SELECTOR)
            const inputHandle = await page.$(`${SEARCH_BOX_SELECTOR} input`)
            await inputHandle.focus()
            await sleep(100)
            let currentValue = await inputHandle.evaluate(el => el.value)
            while (currentValue) {
              await inputHandle.press('Backspace')
              currentValue = await inputHandle.evaluate(el => el.value)
            }
            await inputHandle.type(source.keyword?.trim() || '', { delay: 100 })
            await sleep(500)
            await inputHandle.press('Enter')
          }
        })
      }
    }
  }

  let currentSourceIndex = 0
  afterPageLoad: while (true) {
    // check set security question tip modal
    let setSecurityQuestionTipModelProxy
    try {
      setSecurityQuestionTipModelProxy = await page.waitForSelector('.dialog-wrap.dialog-account-safe', { timeout: 3 * 1000 })
    }
    catch(err) {
      console.log(`cannot find set security question tip modal, just continue`)
    }
    if (
      setSecurityQuestionTipModelProxy
    ) {
      await sleep(1000)
      setSecurityQuestionTipModelProxy = await page.$('.dialog-wrap.dialog-account-safe')
      const closeButtonProxy = await setSecurityQuestionTipModelProxy?.$('.close')

      if (setSecurityQuestionTipModelProxy && closeButtonProxy) {
        await closeButtonProxy.click()
      }
    }

    const filterConditions =
      combineRecommendJobFilterType === CombineRecommendJobFilterType.STATIC_COMBINE
        ? formatStaticCombineFilters(staticCombineRecommendJobFilterConditions)
          : combineFiltersWithConstraintsGenerator(anyCombineRecommendJobFilter)
    let filterConditionIndex = -1
    iterateFilterCondition: for (
      const filterCondition of filterConditions
    ) {
      filterConditionIndex++
      console.log(`current filter condition index to apply: ${filterConditionIndex}`, JSON.stringify(filterCondition))
      findInCurrentFilterCondition: while(true) {
        await sleepWithRandomDelay(2500)

        await Promise.all([
          Promise.race([
            page.waitForSelector(USER_SET_EXPECT_JOB_ENTRIES_SELECTOR),
            page.waitForSelector(RECOMMEND_JOB_ENTRY_SELECTOR),
          ]),
          Promise.race([
            page.waitForSelector(".job-list-container .rec-job-list"),
            page.waitForSelector(".recommend-result-job .job-empty-wrapper")
          ])
        ])
        // await page.click(USER_SET_EXPECT_JOB_ENTRIES_SELECTOR)
        await sleep(3000)
        let onPageCurrentSourceIndex = -1
        for (let i=0; i < computedSourceList.length; i++) {
          const computedSource = computedSourceList[i]
          if (await computedSource.getIsCurrentActiveSource()) {
            onPageCurrentSourceIndex = i
            break
          }
        }
        if (
          (
            combineRecommendJobFilterType === CombineRecommendJobFilterType.STATIC_COMBINE && filterCondition === null
          )
          ||
          (
            combineRecommendJobFilterType === CombineRecommendJobFilterType.ANY_COMBINE &&
            isSkipEmptyConditionForCombineRecommendJobFilter &&
            Object.keys(filterCondition).length &&
            Object.keys(filterCondition).every(k => !filterCondition[k]?.length)
          )
        ) {
          sleep(4000)
          continue iterateFilterCondition
        }
        if (onPageCurrentSourceIndex === currentSourceIndex) {
          // first navigation and can immediately start chat (recommend job)
        } else {
          const sourceResponsePromise = page.waitForResponse(
            response => {
              if (
                bossSite.isUrl(response.url(), '/wapi/zpgeek/pc/recommend/job/list.json') ||
                bossSite.isUrl(response.url(), '/wapi/zpgeek/search/joblist.json')
              ) {
                return true
              }
              return false
            }
          )
          await computedSourceList[currentSourceIndex].setToActiveSource()
          await sourceResponsePromise
          await storeStorage(page).catch(() => void 0)
          await sleepWithRandomDelay(2000)
          await waitForSageTimeOrJustContinue({
            tag: 'afterJobSourceChosen',
            hooks
          })
        }
        await sleepWithRandomDelay(1500)
        await setFilterCondition(filterCondition)
        await sleep(1500) // TODO: accurately check if job list request sent and response received after set condition
        await page.waitForFunction(() => {
          return !document.querySelector('.job-recommend-result .job-rec-loading')
        })
        try {
          const { targetJobIndex, targetJobData, currentAiMatchRecordId } = await new Promise(async (resolve, reject) => {
            try {
              const isJobListRequest = (request) =>
                bossSite.isUrl(request.url(), '/wapi/zpgeek/pc/recommend/job/list.json') ||
                bossSite.isUrl(request.url(), '/wapi/zpgeek/search/joblist.json')
              // job list
              let  recommendJobListElProxy
              try {
                recommendJobListElProxy= await page.waitForSelector('.job-list-container .rec-job-list', { timeout: 5 * 1000 })
              } catch {}
              if (!recommendJobListElProxy){
                await hooks.encounterEmptyRecommendJobList?.promise({
                  pageQuery: await page.evaluate(() => new URL(location.href).searchParams.toString())
                })
                throw new Error('CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION')
              }
              let jobListData = []
              async function updateJobListData () {
                jobListData = await page.evaluate(readJobListFromPage, JOB_LIST_ITEM_FIELDS)
                // due to city can get from list immediately
                // so just set those job which city is not suit to blockJobNotSuit
                // to skip view detail

                // 正则模式：已知类型不在白名单时按薪资策略处理。
                // AI 模式：不做任何本地薪资拦截，全部交给模型。
                const salaryTypeMismatchIds = pickSalaryTypeMismatchJobIds(jobListData, {
                  ...salaryFilterConfig,
                  expectSalaryNotMatchStrategy
                })
                if (!isLlmJobFilterEnabled) {
                  if (expectSalaryNotMatchStrategy === MarkAsNotSuitOp.NO_OP) {
                    for (const id of salaryTypeMismatchIds) {
                      blockJobNotSuit.add(id)
                    }
                  }
                }
                if (isLlmJobFilterEnabled) {
                  await classifyLlmListJobs(jobListData, hooks)
                } else {
                  const cityMismatchIds = pickCityMismatchJobIds(jobListData, {
                    expectCityList,
                    expectCityNotMatchStrategy,
                    expectWorkExpList,
                    expectWorkExpNotMatchStrategy,
                    isSalaryFilterEnabled: isSalaryRangeFilterEnabled,
                    salaryNotMatchStrategyScope: strategyScopeOptionWhenMarkSalaryNotMatch
                  })
                  if (cityMismatchIds.length) {
                    console.log(`add job city not suit into blockJobNotSuit set`)
                    for (const id of cityMismatchIds) {
                      blockJobNotSuit.add(id)
                    }
                  }
                }
              }
              await updateJobListData()

              let hasReachLastPage = false
              let targetJobIndex = -1
              let targetJobData, selectedJobData // they show be same; one is from list, another is from detail
              /** 当前详情这轮 AI 判定落库的记录 id；非 AI 模式恒为 null */
              let currentAiMatchRecordId = null
              // 判断逻辑在 `salary-filter.mjs`（纯函数、有单测）——本文件在 coverage
              // 排除项里，薪资这种「错了会静默少投/多投」的判断不该只长在这里。
              function checkIfSalarySuit(salaryDesc) {
                return isSalarySuit({
                  jobSalary: parseSalary(salaryDesc),
                  expectLow: expectSalaryLow,
                  expectHigh: expectSalaryHigh,
                  calculateWay: expectSalaryCalculateWay,
                  allowedTypes: expectSalaryTypeList,
                  typeRangeSource: salaryFilterConfig
                })
              }
              function getTempTargetJobIndexToCheckDetail () {
                if (isLlmJobFilterEnabled) {
                  return jobListData.findIndex(it => {
                    if (
                      llmListSkippedJobIds.has(it.encryptJobId) ||
                      blockBossNotNewChat.has(it.encryptBossId) ||
                      blockBossNotActive.has(it.encryptBossId) ||
                      blockJobNotSuit.has(it.encryptJobId)
                    ) {
                      return false
                    }
                    const decision = llmListDecisionByJobId.get(it.encryptJobId)
                    if (!decision || decision.status === 'unknown') {
                      // 没有明确符合/不符合：跳过，不臆测
                      llmListSkippedJobIds.add(it.encryptJobId)
                      return false
                    }
                    if (decision.status === 'match') return true

                    // 列表阶段明确不符合：只有 Prompt 要求标记、且对应字段策略确实是
                    // BOSS/本地标记时，才进详情执行标记；否则直接跳过。
                    const strategy = getLlmListNotMatchStrategy(decision.reasonType)
                    if (decision.shouldMarkNotSuit && isMarkableNotSuitStrategy(strategy)) {
                      return true
                    }
                    llmListSkippedJobIds.add(it.encryptJobId)
                    blockJobNotSuit.add(it.encryptJobId)
                    return false
                  })
                }
                return jobListData.findIndex(it => {
                  return !blockBossNotNewChat.has(it.encryptBossId) &&
                    !blockBossNotActive.has(it.encryptBossId) &&
                    !blockJobNotSuit.has(it.encryptJobId) &&
                    (
                      (
                        enableCompanyAllowList ?
                          [...expectCompanySet].find(
                            name => it.brandName?.toLowerCase?.()?.includes(name.toLowerCase())
                          )
                          :
                          true
                      ) || (
                        // enter job detail to mark as not suit for city filter
                        (
                          Array.isArray(expectCityList) &&
                          expectCityList.length &&
                          [
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
                          ].includes(expectCityNotMatchStrategy) &&
                          strategyScopeOptionWhenMarkJobCityNotMatch === StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB
                        ) ? !expectCityList.includes(it.cityName) : false
                      ) || (
                        // enter job detail to mark as not suit for work exp filter
                        (
                          Array.isArray(expectWorkExpList) &&
                          expectWorkExpList.length &&
                          [
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
                          ].includes(expectWorkExpNotMatchStrategy) &&
                          strategyScopeOptionWhenMarkJobWorkExpNotMatch === StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB
                        ) ? !matchesWorkExperience(it.jobExperience, expectWorkExpList) : false
                      ) || (
                        // enter job detail to mark as not suit for salary filter
                        (
                          isSalaryFilterEnabled &&
                          [
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
                          ].includes(expectSalaryNotMatchStrategy) &&
                          strategyScopeOptionWhenMarkSalaryNotMatch === StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB
                        ) ? resolveJobSalaryType(parseSalary(it.salaryDesc)) !== null &&
                          !checkIfSalarySuit(it.salaryDesc) : false
                      ) || (
                        // enter job detail to mark as not suit for company name filter
                        !!blockCompanyNameRegExp &&
                        blockCompanyNameRegExp.test(it.brandName?.toLowerCase?.() ?? '') &&
                          [
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
                          ].includes(blockCompanyNameRegMatchStrategy)
                      )
                    )
                })
              }
              continueFind: while (targetJobIndex < 0 && !hasReachLastPage) {
                currentAiMatchRecordId = null
                // when disable company allow list, we will believe that the first one in the list is your expect job.
                let tempTargetJobIndexToCheckDetail = getTempTargetJobIndexToCheckDetail()
                while (tempTargetJobIndexToCheckDetail < 0 && !hasReachLastPage) {
                  // fetch new
                  const recommendJobListElBBox = await recommendJobListElProxy.boundingBox()
                  const windowInnerHeight = await page.evaluate('window.innerHeight')
                  await page.mouse.move(
                    recommendJobListElBBox.x + recommendJobListElBBox.width / 2,
                    windowInnerHeight / 2
                  )
                  let scrolledHeight = 0
                  const increase = 40 + Math.floor(30 * Math.random())
                  // 一次下滚最多等 60 秒（100ms × 600）。没有新页请求却还在
                  // 继续滚，说明等待链路坏了——报错退出，不能一路滚到列表底部。
                  const maxScrollTicksWithoutNextPage = 600
                  let scrollTicksWithoutNextPage = 0
                  // 一页一个 waiter：拿到该页 request 后只等它对应的 response。
                  // 旧实现在 Puppeteer 下单参 page.off 是空操作，监听器会一直
                  // 保留；迁到 Playwright 后 off 真正生效，必须在每页重新注册。
                  const nextPageWaiter = createNextJobListPageWaiter({
                    page,
                    isJobListRequest
                  })
                  try {
                    while (!nextPageWaiter.hasRequest && !hasReachLastPage) {
                      if (scrollTicksWithoutNextPage >= maxScrollTicksWithoutNextPage) {
                        throw new Error('JOB_LIST_NEXT_PAGE_TIMEOUT')
                      }
                      scrollTicksWithoutNextPage += 1
                      scrolledHeight += increase
                      await page.mouse.wheel(0, increase);
                      await sleep(100)
                      hasReachLastPage = await page.evaluate(`
                        !(document.querySelector('.page-jobs-main')?.__vue__?.hasMore)
                      `)
                      if (hasReachLastPage) {
                        console.log(`Arrive the terminal of the job list.`)
                      }
                    }
                    if (nextPageWaiter.hasRequest) {
                      // 等到该页响应再继续，保证 updateJobListData 读到完整一页。
                      await nextPageWaiter.promise
                    }
                  } finally {
                    nextPageWaiter.dispose()
                  }
                  await waitForSageTimeOrJustContinue({
                    tag: 'afterJobListPageFetched',
                    hooks
                  })
                  await sleep(5000)
                  await updateJobListData()
                  tempTargetJobIndexToCheckDetail = getTempTargetJobIndexToCheckDetail()
                }

                if (tempTargetJobIndexToCheckDetail < 0 && hasReachLastPage) {
                  // has reach last page and not find target job
                  reject(new Error('CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION'))
                  return
                }

                //#region here to check detail
                if (tempTargetJobIndexToCheckDetail >= 0) {
                  // scroll that target element into view
                  await page.evaluate(`
                    targetEl = document.querySelector("ul.rec-job-list").children[${tempTargetJobIndexToCheckDetail}]
                    targetEl.scrollIntoView({
                      behavior: 'auto',
                      block: 'center'
                    })
                  `)

                  await sleepWithRandomDelay(200)

                  if (tempTargetJobIndexToCheckDetail === 0) {
                  } else {
                    const recommendJobItemList = await recommendJobListElProxy.$$('li.job-card-box')
                    const targetJobElProxy = recommendJobItemList[tempTargetJobIndexToCheckDetail]
                    if (!targetJobElProxy) {
                      throw new Error(`CANNOT_FIND_TARGET_JOB_ELEMENT_AT_${tempTargetJobIndexToCheckDetail}`)
                    }
                    // click that element
                    await sleep(500)
                    // 兜底：上一轮开聊的招呼弹窗若还开着，遮罩会吃掉这次点击
                    const leftoverGreetDialogButton = await page.$('.greet-boss-dialog .greet-boss-footer .cancel-btn')
                    if (leftoverGreetDialogButton) {
                      await leftoverGreetDialogButton.click()
                      await sleep(500)
                    }
                    const targetJobId = jobListData[tempTargetJobIndexToCheckDetail]?.encryptJobId
                    const detailResponsePromise = page.waitForResponse(
                      response => {
                        if (!bossSite.isUrl(response.url(), '/wapi/zpgeek/job/detail.json')) {
                          return false
                        }
                        // 监听提前到点击之前后，必须排除上一个职位仍在途的详情响应
                        let responseJobId = ''
                        try {
                          const responseUrl = new URL(response.url())
                          responseJobId =
                            responseUrl.searchParams.get('jobId') ||
                            responseUrl.searchParams.get('encryptJobId') ||
                            ''
                        } catch {
                          // URL 解析失败就退回宽松匹配
                        }
                        return !responseJobId || !targetJobId || responseJobId === targetJobId
                      }
                    )
                    await targetJobElProxy.click()
                    await detailResponsePromise
                    await sleepWithRandomDelay(2000)
                  }
                  await waitForSageTimeOrJustContinue({
                    tag: 'afterJobDetailFetched',
                    hooks
                  })
                  targetJobData = await page.evaluate(readJobDetailFromPage, {
                    jobInfo: JOB_DETAIL_JOB_INFO_FIELDS,
                    bossInfo: JOB_DETAIL_BOSS_INFO_FIELDS,
                    brandComInfo: JOB_DETAIL_BRAND_COM_INFO_FIELDS
                  })
                  selectedJobData = await page.evaluate(
                    readCurrentJobFromPage,
                    JOB_CURRENT_ITEM_FIELDS
                  )
                  if (!targetJobData?.jobInfo?.encryptId || !selectedJobData) {
                    // 详情页没加载出可用的白名单数据：按「无候选/信息不足」跳过，
                    // 不把空对象送进持久化，也不让同一职位无限重试。
                    const skippedJobId =
                      jobListData[tempTargetJobIndexToCheckDetail]?.encryptJobId
                    console.log(
                      `[job-detail] 详情数据不完整，跳过：${skippedJobId ?? 'unknown'}`
                    )
                    if (!skippedJobId) {
                      throw new Error('CANNOT_READ_JOB_DETAIL')
                    }
                    blockJobNotSuit.add(skippedJobId)
                    llmListSkippedJobIds.add(skippedJobId)
                    continue continueFind
                  }
                  // save the job detail info
                  await hooks.jobDetailIsGetFromRecommendList?.promise(targetJobData)

                  //#region collect not suit reasons
                  const notSuitReasonIdToStrategyMap = {}
                  // 本次命中的全部原因（在下面条件判定后填充）；handler 通过闭包读它
                  const notSuitReasonCodes = []
                  const notSuitMarkContext = {
                    notSuitReasons: notSuitReasonCodes,
                    filterConditions: filterConditionSnapshot,
                    // 匹配方式在这里统一决定，避免每个 handler 各写一遍
                    matchMethod: isLlmJobFilterEnabled
                      ? JobMatchMethod.AI
                      : JobMatchMethod.STRING_OR_REGEX,
                    aiMatchRecordId: currentAiMatchRecordId
                  }
                  // 所有 handler 都经这里调用，保证「执行标记」和「记录全部原因/条件」
                  // 不会因为漏改某一处而分裂。
                  const markAsNotSuit = (jobData, opts) =>
                    hooks.jobMarkedAsNotSuit.promise(jobData, { ...opts, ...notSuitMarkContext })
                  const notSuitConditionHandleMap = {
                    async companyName() {
                      blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      // 与其它五个 handler 同一口径：本地策略直接本地标记；BOSS 策略在
                      // 没有「不合适」入口的推荐 / 搜索列表里降级为本地标记。
                      // 此前这里是 `&&`，导致期望 tab（有入口）下本地策略什么都不做、
                      // 推荐 / 搜索下 BOSS 策略仍记成 BOSS 标记却没真正标记。
                      if (blockCompanyNameRegMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL || !await page.$('.job-detail-box .job-detail-operate .not-suitable')) {
                        try {
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT,
                              extInfo: null,
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch {
                        }
                      }
                      else if (blockCompanyNameRegMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS) {
                        try {
                          await waitForSageTimeOrJustContinue({
                            tag: 'beforeJobNotSuitMarked',
                            hooks
                          })
                          const { chosenReasonInUi } = await markJobAsNotSuitInRecommendPage(MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT)
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT,
                              extInfo: {
                                chosenReasonInUi
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch(err) {
                          console.error(`mark company name not suit failed`, err)
                        }
                      }
                    },
                    async active() {
                      blockBossNotActive.add(targetJobData.jobInfo.encryptUserId)
                      if (jobNotActiveStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL || !await page.$('.job-detail-box .job-detail-operate .not-suitable')) {
                        try {
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.BOSS_INACTIVE,
                              extInfo: null,
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch {
                        }
                      }
                      else if (jobNotActiveStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS) {
                        try {
                          await waitForSageTimeOrJustContinue({
                            tag: 'beforeJobNotSuitMarked',
                            hooks
                          })
                          const { chosenReasonInUi } = await markJobAsNotSuitInRecommendPage(MarkAsNotSuitReason.BOSS_INACTIVE)
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.BOSS_INACTIVE,
                              extInfo: {
                                bossActiveTimeDesc: targetJobData.bossInfo.activeTimeDesc,
                                chosenReasonInUi
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch(err) {
                          console.error(`mark boss inactive failed`, err)
                        }
                      }
                    },
                    async city() {
                      blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      if (expectCityNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL || !await page.$('.job-detail-box .job-detail-operate .not-suitable')) {
                        try {
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT,
                              extInfo: null,
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch {
                        }
                      }
                      else if (expectCityNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS) {
                        try {
                          await waitForSageTimeOrJustContinue({
                            tag: 'beforeJobNotSuitMarked',
                            hooks
                          })
                          const { chosenReasonInUi } = await markJobAsNotSuitInRecommendPage(MarkAsNotSuitReason.JOB_CITY_NOT_SUIT)
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT,
                              extInfo: {
                                chosenReasonInUi
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch(err) {
                          console.error(`mark job city not suit failed`, err)
                        }
                      }
                    },
                    async workExp() {
                      blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      if (expectWorkExpNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL || !await page.$('.job-detail-box .job-detail-operate .not-suitable')) {
                        try {
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT,
                              extInfo: null,
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch {
                        }
                      }
                      else if (expectWorkExpNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS) {
                        try {
                          await waitForSageTimeOrJustContinue({
                            tag: 'beforeJobNotSuitMarked',
                            hooks
                          })
                          const { chosenReasonInUi } = await markJobAsNotSuitInRecommendPage(MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT)
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT,
                              extInfo: {
                                chosenReasonInUi
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch(err) {
                          console.error(`mark job work exp not suit failed`, err)
                        }
                      }
                    },
                    async jobDetail() {
                      blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      if (jobNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL || !await page.$('.job-detail-box .job-detail-operate .not-suitable')) {
                        try {
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_NOT_SUIT,
                              extInfo: null,
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch {
                        }
                      }
                      else if (jobNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS) {
                        try {
                          await waitForSageTimeOrJustContinue({
                            tag: 'beforeJobNotSuitMarked',
                            hooks
                          })
                          const { chosenReasonInUi } = await markJobAsNotSuitInRecommendPage(MarkAsNotSuitReason.JOB_NOT_SUIT)
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_NOT_SUIT,
                              extInfo: {
                                bossActiveTimeDesc: targetJobData.bossInfo.activeTimeDesc,
                                chosenReasonInUi
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch(err) {
                          console.error(`mark job detail not suit failed`, err)
                        }
                      }
                    },
                    async salary() {
                      blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      if (expectSalaryNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL || !await page.$('.job-detail-box .job-detail-operate .not-suitable')) {
                        try {
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT,
                              extInfo: {
                                salaryDesc: selectedJobData.salaryDesc,
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch {
                        }
                      }
                      else if (expectSalaryNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS) {
                        try {
                          await waitForSageTimeOrJustContinue({
                            tag: 'beforeJobNotSuitMarked',
                            hooks
                          })
                          const { chosenReasonInUi } = await markJobAsNotSuitInRecommendPage(MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT)
                          await markAsNotSuit(
                            targetJobData,
                            {
                              markFrom: ChatStartupFrom.AutoFromRecommendList,
                              markReason: MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT,
                              extInfo: {
                                salaryDesc: selectedJobData.salaryDesc,
                                chosenReasonInUi
                              },
                              markOp: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
                              jobSource: JobSource[computedSourceList[currentSourceIndex]?.type]
                            }
                          )
                        } catch(err) {
                          console.error(`mark job salary not suit failed`, err)
                        }
                      }
                    }
                  }

                  if (isLlmJobFilterEnabled) {
                    const llmListDecision = llmListDecisionByJobId.get(
                      targetJobData.jobInfo.encryptId
                    )

                    // 列表阶段已判定「不符合但要求标记」：详情已经打开，直接按对应字段策略标记。
                    // 这里不再跑详情判定，但列表判定本身也要落一条 AI 匹配记录——标记记录靠
                    // aiMatchRecordId 关联它，「AI见解」才有匹配度/见解/理由可展示。
                    // 列表阶段没有逐职位的思考内容，thinkingContent 留空。
                    if (llmListDecision?.status === 'mismatch') {
                      currentAiMatchRecordId = await saveLlmMatchRecord(
                        hooks,
                        targetJobData.jobInfo.encryptId,
                        llmListDecision
                      )
                      notSuitMarkContext.aiMatchRecordId = currentAiMatchRecordId
                      const handlerKey = listReasonTypeToHandlerKey(llmListDecision.reasonType)
                      const reason = NOT_SUIT_CONDITION_REASON_MAP[handlerKey]
                      if (reason !== undefined) notSuitReasonCodes.push(reason)
                      await notSuitConditionHandleMap[handlerKey]?.()
                      // 无论 BOSS 标记是否成功都别再重复进这个详情——否则会死循环
                      blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      continue continueFind
                    }

                    if (!llmJobFilterConfig) {
                      throw new LlmJobFilterError('没有可用的大语言模型配置，无法执行 AI 职位筛选')
                    }
                    await waitForSageTimeOrJustContinue({ tag: 'beforeLlmDetailFilter', hooks })
                    const detailJobId = targetJobData.jobInfo?.encryptId ?? ''
                    simulationProgress.startDetail(detailJobId)
                    let detailResult
                    try {
                      detailResult = await classifyJobDetailWithCache({
                        encryptJobId: detailJobId,
                        llmConfig: llmJobFilterConfig,
                        prompt: jobFilterLlmPrompt,
                        resumeMarkdown: jobFilterResumeMarkdown,
                        job: {
                          company: selectedJobData?.brandName ?? '',
                          jobName: targetJobData.jobInfo?.jobName ?? '',
                          positionName: targetJobData.jobInfo?.positionName ?? '',
                          postDescription: targetJobData.jobInfo?.postDescription ?? '',
                          activeTimeDesc: targetJobData.bossInfo?.activeTimeDesc ?? '',
                          experience: selectedJobData?.jobExperience ?? '',
                          degree: selectedJobData?.degreeName ?? '',
                          salary: selectedJobData?.salaryDesc ?? '',
                          city: selectedJobData?.cityName ?? ''
                        },
                        cacheClient: aiFilterVerificationCacheClient,
                        cacheEnabled: isAiFilterVerificationCacheOn
                      })
                    } catch (err) {
                      simulationProgress.abortDetail(detailJobId)
                      throw err
                    }
                    const { decision: detailDecision } = detailResult
                    simulationProgress.finishDetail(detailJobId, {
                      cached: detailResult.cached === true
                    })
                    // 详情阶段的 match / mismatch 是最终判定，落一条 AI 匹配记录；
                    // unknown 只是「信息不足」，不构成判定，不落库。
                    if (detailDecision.status !== 'unknown') {
                      currentAiMatchRecordId = await saveLlmMatchRecord(
                        hooks,
                        targetJobData.jobInfo.encryptId,
                        detailDecision
                      )
                      notSuitMarkContext.aiMatchRecordId = currentAiMatchRecordId
                    }

                    if (detailDecision.status !== 'match') {
                      if (detailDecision.status === 'mismatch' && detailDecision.shouldMarkNotSuit) {
                        const reason = detailDecision.reasonType === 'active'
                          ? MarkAsNotSuitReason.BOSS_INACTIVE
                          : MarkAsNotSuitReason.JOB_NOT_SUIT
                        notSuitReasonCodes.push(reason)
                        await notSuitConditionHandleMap[
                          detailReasonTypeToHandlerKey(detailDecision.reasonType)
                        ]?.()
                        blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      } else {
                        blockJobNotSuit.add(targetJobData.jobInfo.encryptId)
                      }
                      continue continueFind
                    }
                    // match：跳过下面所有旧正则/城市/经验/薪资判定，直接进入开聊
                  } else {
                  const evaluation = evaluateJobForRegexFilters({
                    job: {
                      companyName: selectedJobData.brandName,
                      jobName: targetJobData.jobInfo.jobName,
                      positionName: targetJobData.jobInfo.positionName,
                      postDescription: targetJobData.jobInfo.postDescription,
                      cityName: selectedJobData.cityName,
                      jobExperience: selectedJobData.jobExperience,
                      degreeName: selectedJobData.degreeName,
                      salaryDesc: selectedJobData.salaryDesc,
                      activeTimeDesc: targetJobData.bossInfo.activeTimeDesc
                    },
                    config: {
                      enableCompanyAllowList,
                      expectCompanies: [...expectCompanySet],
                      blockCompanyNameRegExpStr,
                      expectCityList,
                      expectWorkExpList,
                      expectSalaryTypeList,
                      expectSalaryLow,
                      expectSalaryHigh,
                      expectSalaryCalculateWay,
                      expectSalaryMonthYuanLow,
                      expectSalaryMonthYuanHigh,
                      expectSalaryWeekYuanLow,
                      expectSalaryWeekYuanHigh,
                      expectSalaryDayYuanLow,
                      expectSalaryDayYuanHigh,
                      expectSalaryHourYuanLow,
                      expectSalaryHourYuanHigh,
                      expectJobNameRegExpStr,
                      expectJobTypeRegExpStr,
                      expectJobDescRegExpStr,
                      jobDetailRegExpMatchLogic,
                      markAsNotActiveSelectedTimeRange
                    }
                  })
                  Object.assign(
                    notSuitReasonIdToStrategyMap,
                    buildNotSuitConditionMap(
                      evaluation.reasons.map(reason => reason.code),
                      {
                        companyName: blockCompanyNameRegMatchStrategy,
                        active: jobNotActiveStrategy,
                        city: expectCityNotMatchStrategy,
                        workExp: expectWorkExpNotMatchStrategy,
                        jobDetail: jobNotMatchStrategy,
                        salary: expectSalaryNotMatchStrategy
                      }
                    )
                  )
                  notSuitReasonCodes.push(...resolveNotSuitReasonCodes(notSuitReasonIdToStrategyMap))
                  const markCondition = pickNotSuitMarkCondition(notSuitReasonIdToStrategyMap)
                  if (markCondition) {
                    await notSuitConditionHandleMap[markCondition]()
                    continue continueFind
                  }
                  // #endregion
                  }
                  if (
                    // test company again - when allow list not include target company, just skip
                    (
                      !isLlmJobFilterEnabled &&
                      enableCompanyAllowList &&
                      ![...expectCompanySet].find(
                        name => selectedJobData.brandName?.toLowerCase?.()?.includes(name.toLowerCase())
                      )
                    ) ||
                    // check if job has been marked as not suit, or its boss is inactive
                    //
                    // 这两个集合**键域不同**：blockJobNotSuit 存岗位 id，
                    // blockBossNotActive 存 boss id。原实现把两者摊平进一个数组，
                    // 统一拿岗位 id 去 .includes —— boss 那半边永远不可能命中，
                    // 「该 boss 不活跃」这条判定实际上从来没生效过（KI-2）。
                    // 各自用各自的键分开判。
                    blockJobNotSuit.has(targetJobData.jobInfo.encryptId) ||
                    blockBossNotActive.has(targetJobData.jobInfo.encryptUserId)
                  ) {
                    // just skip
                    continue continueFind
                  }
                  const startChatButtonInnerHTML = await page.evaluate('document.querySelector(".job-detail-box .op-btn.op-btn-chat")?.innerHTML.trim()')
                  if (startChatButtonInnerHTML !== '立即沟通') {
                    blockBossNotNewChat.add(targetJobData.jobInfo.encryptUserId)
                    continue continueFind
                  }
                  targetJobIndex = tempTargetJobIndexToCheckDetail
                  //#endregion
                }

                if (targetJobIndex < 0 && hasReachLastPage) {
                  // has reach last page and not find target job
                  reject(new Error('CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION'))
                  return
                }
              }

              resolve(
                {
                  targetJobIndex,
                  targetJobData,
                  currentAiMatchRecordId
                }
              )
            } catch(err) {
              reject(err)
            }
          })
          await waitForSageTimeOrJustContinue({
            tag: 'beforeJobChatStartup',
            hooks
          })
          await sleepWithRandomDelay(1000)
          const startChatButtonInnerHTML = await page.evaluate('document.querySelector(".job-detail-box .op-btn.op-btn-chat")?.innerHTML.trim()')

          await hooks.newChatWillStartup?.promise(targetJobData)
          const startChatButtonProxy = await page.$('.job-detail-box .op-btn.op-btn-chat')
          await sleep(500)
          if (!startChatButtonProxy) {
            throw new Error('CANNOT_FIND_START_CHAT_BUTTON')
          }
          // 兜底：上一轮的招呼弹窗若还开着，会挡住开聊按钮
          const leftoverChatDialogButton = await page.$('.greet-boss-dialog .greet-boss-footer .cancel-btn')
          if (leftoverChatDialogButton) {
            await leftoverChatDialogButton.click()
            await sleep(500)
          }
          /**
           * 必须在点击之前创建 waitForResponse：mock 站点的响应是 120ms 级，
           * 点击后再挂监听会错过响应，最终以 30s 超时收场。
           */
          const createAddFriendResponsePromise = () => page.waitForResponse(
            response => {
              if (
                bossSite.isUrl(response.url(), '/wapi/zpgeek/friend/add.json') &&
                response.url().includes(`jobId=${targetJobData.jobInfo.encryptId}`)
              ) {
                return true
              }
              return false
            }
          )
          const waitAddFriendResponse = async (responsePromise = createAddFriendResponsePromise()) => {
            const addFriendResponse = await responsePromise
            await sleepWithRandomDelay(3000)
            let res
            try {
              res = await addFriendResponse.json()
              return res
            }
            catch(err) {
              await sleep(2000)
              if (bossSite.isSamePage(page.url(), '/web/geek/chat')) {
                throw new Error('PAGE_JUMPED_TO_CHAT_PAGE')
              }
              else {
                throw err
              }
            }
          }
          //#region click the chat button（监听已在上面创建）
          const addFriendResponsePromise = createAddFriendResponsePromise()
          // 详情面板是吸顶内部滚动区：显式滚到顶部并让开聊按钮进入视口，
          // 避免 puppeteer 默认滚动把点击落到职位卡片上（模拟运行偶发 30s 超时）
          await startChatButtonProxy.evaluate((el) => {
            const container = el.closest('.job-detail-container')
            if (container instanceof HTMLElement) container.scrollTop = 0
            el.scrollIntoView({ block: 'center' })
          })
          await sleep(300)
          await startChatButtonProxy.click()
          const waitAndHandleChatSuccess = async ({ hasGoToChatPage = false } = {}) => {
            await hooks.newChatStartup?.promise(
              targetJobData,
              {
                chatStartupFrom: ChatStartupFrom.AutoFromRecommendList,
                jobSource: JobSource[computedSourceList[currentSourceIndex]?.type],
                matchMethod: isLlmJobFilterEnabled
                  ? JobMatchMethod.AI
                  : JobMatchMethod.STRING_OR_REGEX,
                aiMatchRecordId: currentAiMatchRecordId,
                // 开聊记录也要能回看当时生效的筛选条件（与标记记录同一份快照）
                filterConditions: filterConditionSnapshot
              }
            )
            blockBossNotNewChat.add(targetJobData.jobInfo.encryptUserId)

            await storeStorage(page).catch(() => void 0)
            await sleepWithRandomDelay(1500)
            if (hasGoToChatPage) {
              await page.goBack()
              await page.waitForFunction((pageUrl) => {
                return location.href.startsWith(pageUrl) && document.readyState === 'complete'
              }, recommendJobPageUrl)
              await sleepWithRandomDelay(2000)
            }
            // 弹窗在响应之后由页面渲染，等它出现再关；只查一次 page.$ 会漏掉。
            // 跳去聊天页再 goBack 的路径上通常没有这个弹窗，就不必等满超时。
            const closeDialogButtonProxy = hasGoToChatPage
              ? await page.$('.greet-boss-dialog .greet-boss-footer .cancel-btn')
              : await page
                  .waitForSelector('.greet-boss-dialog .greet-boss-footer .cancel-btn', { timeout: 2000 })
                  .catch(() => null)
            if (closeDialogButtonProxy) {
              await closeDialogButtonProxy.click()
              await sleepWithRandomDelay(2000)
            }
          }
          const handleAddFriendResponse = async (res, { hasGoToChatPage = false } = {}) => {
            if (res.code === 0) {
              await waitAndHandleChatSuccess({ hasGoToChatPage })
            }
            else if (
              res.zpData.bizCode === 1 &&
              res.zpData.bizData?.chatRemindDialog?.blockLevel === 0 &&
              /剩\d+次沟通机会/.test(res.zpData.bizData?.chatRemindDialog?.content)
            ) {
              await waitForSageTimeOrJustContinue({
                tag: 'beforeJobChatStartupAfterTwiceConfirm',
                hooks
              })
              const confirmButton = await page.waitForSelector('.chat-block-dialog .chat-block-footer .sure-btn')
              const nextResponsePromise = createAddFriendResponsePromise()
              await confirmButton.click()
              const nextRes = await waitAddFriendResponse(nextResponsePromise)
              await handleAddFriendResponse(nextRes)
            }
            else if (
              res.zpData.bizCode === 1 &&
              /猎头/.test(res.zpData.bizData?.chatRemindDialog?.content)
            ) {
              await waitForSageTimeOrJustContinue({
                tag: 'beforeJobChatStartupAfterTwiceConfirm',
                hooks
              })
              const confirmButton = await page.waitForSelector(`xpath=//*[contains(@class, "chat-block-dialog")]//*[contains(@class, "chat-block-footer")]//*[contains(text(), "继续")]`)
              const nextResponsePromise = createAddFriendResponsePromise()
              await confirmButton.click()
              const nextRes = await waitAddFriendResponse(nextResponsePromise)
              await handleAddFriendResponse(nextRes)
            }
            else if (
              res.zpData.bizCode === 1 &&
              res.zpData.bizData?.chatRemindDialog?.blockLevel === 0 && 
              (
                res.zpData.bizData?.chatRemindDialog?.content === `今日沟通人数已达上限，请明天再试` ||
                /明天再来/.test(res.zpData.bizData?.chatRemindDialog?.content)
              )
            ) {
              // startup chat error, may the chance of today has used out
              await storeStorage(page).catch(() => void 0)
              throw new Error('STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT')
            }
            else {
              console.error(
                JSON.stringify(res, null, 2)
              )
              throw new Error('STARTUP_CHAT_ERROR_WITH_UNKNOWN_ERROR')
            }
          }
          let res
          try {
            res = await waitAddFriendResponse(addFriendResponsePromise)
            await handleAddFriendResponse(res)
          }
          catch (err) {
            if (err instanceof Error && err.message === 'PAGE_JUMPED_TO_CHAT_PAGE') {
              await handleAddFriendResponse({
                code: 0
              }, { hasGoToChatPage: true })
            }
            else {
              throw err
            }
          }
        } catch (err) {
          if (err instanceof Error) {
            switch (err.message) {
              case 'CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION': {
                await sleepWithRandomDelay(25 * 1000)
                continue iterateFilterCondition;
              }
              case 'STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT': {
                // 额度用尽是**当天的终态**：不再睡一小时重试——那会让守护进程每小时重开
                // 一次浏览器，一夜下来没有终止点。直接抛给 worker，由它上报
                // DAILY_QUOTA_EXHAUSTED 后退出，守护进程按不可重启终态发通知。
                // 这里也不再调 errorEncounter：否则同一次结束会既发错误通知又发终态通知。
                console.error('Today chance has used out; exiting with DAILY_QUOTA_EXHAUSTED.')
                throw err
              }
              case 'STARTUP_CHAT_ERROR_WITH_UNKNOWN_ERROR': {
                hooks.errorEncounter?.call([err.message, err.stack].join('\n'))
                throw err
              }
              default: {
                hooks.errorEncounter?.call([err.message, err.stack].join('\n'))
                throw err
              }
            }
          } else {
            hooks.errorEncounter?.call(err)
            throw err
          }
        }
      }
    }
    // for of reach terminal
    if (
      currentSourceIndex + 1 >= computedSourceList.length
    ) {
      hooks.noPositionFoundForCurrentJob?.call()
      hooks.noPositionFoundAfterTraverseAllJob?.call()
      // 宿主的「整轮结束」钩子：返回数字即作为本轮等待时长。
      // 无人值守时宿主会把连续空转后的重扫放慢（见 worker 的 idle-tracker），
      // 未定义该钩子或未返回数字时保持原来的 20–50 秒随机。
      await sleep(resolveTraversalDelay(hooks.traversalCompleted?.call()))
      await page.goto(recommendJobPageUrl)
      await page.waitForLoadState('load')
      currentSourceIndex = 0
    } else {
      hooks.noPositionFoundForCurrentJob?.call()
      await sleep((10 + 15 * Math.random()) * 1000)
      currentSourceIndex += 1
    }
  }
}

export async function mainLoop (hooks, options = {}) {
  const executablePath =
    options.executablePath ?? process.env.CHROMIUM_EXECUTABLE_PATH ?? null
  try {
    // 浏览器启动这一层有退避（见 @geekgeekrun/utils/browser-launch-backoff.mjs）：
    // 一次尝试 = 启动 + 打开初始化测试页；起不来时 5s → 10s 重试，3 次仍失败就抛 BrowserLaunchFailedError，
    // 由 worker 的 catch 上报 BROWSER_LAUNCH_FAILED 后退出——不再每 5 秒无限重来。
    const session = await launchWithBackoff({
      backoff: browserLaunchBackoff,
      sleep,
      onExhausted: browserLaunchExhaustedHandler ?? undefined,
      launch: () => launchBrowserOnce(executablePath),
      onRetry: ({ attempt, maxAttempts, delayMs, error }) => {
        console.error(
          `[browser-init] 第 ${attempt}/${maxAttempts} 次初始化失败（启动或测试页访问），${delayMs}ms 后重试：${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    })
    browser = session.browser
    browserContext = session.context
    // 首次初始化完成（测试页已通过）——通知上层把「浏览器初始化测试页面访问」点亮
    hooks.browserInitTestPassed?.call()
    hooks.browserLaunched?.call(browser)
    page = browserContext.pages()[0] ?? (await browserContext.newPage())
    hooks.pageGotten?.call(page)
    //set cookies
    const bossCookies = readStorageFile('boss-cookies.json') ?? []
    const bossLocalStorage = readStorageFile('boss-local-storage.json') ?? {}
    await hooks.cookieWillSet?.promise({ cookies: bossCookies, browser })
    await browserContext.addCookies(toPlaywrightCookieList(bossCookies))
    await setDomainLocalStorage(browserContext, localStoragePageUrl, bossLocalStorage)
    await page.bringToFront()
    // __GGR_INJECT_ANTI_ANTI_DEBUGGER__
    await hooks.mainFlowWillLaunch?.promise({
      jobNotMatchStrategy,
      jobNotActiveStrategy,
      expectCityNotMatchStrategy,
      blockJobNotSuit,
      blockBossNotActive,
      blockBossNotNewChat
    })
    await toRecommendPage(hooks)
    // goto search

    // ;await browser.close()
  } catch (err) {
    await closeBrowserWindow()
    throw err
  }
}

export async function closeBrowserWindow () {
  const context = browserContext
  const currentBrowser = browser
  browserContext = null
  browser = null
  page = null
  await context?.close().catch(() => void 0)
  await currentBrowser?.close().catch(() => void 0)
}

async function storeStorage (page) {
  // mock 页面的 cookie/localStorage 没有价值，更不能拿它覆盖真实登录态
  if (bossSite.isMock) return
  const [
    cookies, localStorage
  ] = await Promise.all([
    page.context().cookies().then(toAppCookieList),
    page.evaluate(() => {
      return JSON.stringify(window.localStorage)
    }).then(res => JSON.parse(res))
  ])
  return Promise.all(
    [
      writeStorageFile('boss-cookies.json', cookies),
      writeStorageFile('boss-local-storage.json', localStorage),
    ]
  )
}
