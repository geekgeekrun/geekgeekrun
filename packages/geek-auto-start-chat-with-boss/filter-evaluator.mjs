import { parseSalary } from '@geekgeekrun/sqlite-plugin/dist/utils/parser.js'
import { matchesWorkExperience } from './work-exp-filter.mjs'
import { isBossNotActive } from './boss-activeness.mjs'
import {
  isAnySalaryRangeConfigured,
  isSalaryFilterDimensionEnabled,
  isSalarySuit,
  isSalaryTypeAllowed,
  resolveJobSalaryType
} from './salary-filter.mjs'

/**
 * 正则模式的职位匹配评估器（纯函数）。
 *
 * 这是从自动开聊主脚本里抽出来的判定口径，供主脚本筛选流程使用：
 * 输入一个职位（列表字段或详情字段）与当前筛选配置，输出是否匹配及命中原因。
 *
 * 约定：
 * - 未配置的维度不参与判定；为空数组/空字符串都表示“不限制”。
 * - `skipMissingFields` 用于岗位库这种没有城市/活跃度的来源：字段缺失时记为
 *   `skipped`，不误判为不匹配；默认 false，缺失按现有自动开聊口径处理。
 * - 不读写数据库、不启动浏览器、不调用 LLM。
 */

export const FILTER_REASON_LABELS = {
  COMPANY_NOT_ALLOWED: '公司不在期望公司清单',
  COMPANY_BLOCKED: '公司命中屏蔽正则',
  CITY_MISMATCH: '城市不在期望城市',
  WORK_EXP_MISMATCH: '工作经验不在期望范围',
  DEGREE_MISMATCH: '学历不在期望范围',
  SALARY_MISMATCH: '薪资不在期望范围',
  SALARY_UNPARSABLE: '薪资文案无法解析',
  JOB_DETAIL_MISMATCH: '职位名称/类型/描述不匹配',
  BOSS_INACTIVE: 'BOSS 活跃度不足'
}

const SKIP_REASON_LABELS = {
  CITY_UNKNOWN: '职位未提供城市，跳过城市判定',
  WORK_EXP_UNKNOWN: '职位未提供工作经验，跳过经验判定',
  DEGREE_UNKNOWN: '职位未提供学历，跳过学历判定',
  SALARY_UNKNOWN: '职位未提供薪资，跳过薪资判定',
  ACTIVE_UNKNOWN: '职位未提供活跃度，跳过活跃度判定'
}

function text(value) {
  return typeof value === 'string' ? value : ''
}

function values(value) {
  return Array.isArray(value) ? value.filter((it) => typeof it === 'string' && it.trim()) : []
}

function hasValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== ''
}

function normalizeJob(job = {}) {
  return {
    companyName: text(job.companyName ?? job.brandName),
    jobName: text(job.jobName),
    positionName: text(job.positionName),
    description: text(job.postDescription ?? job.description),
    cityName: text(job.cityName ?? job.locationName),
    workExp: text(job.jobExperience ?? job.experienceName),
    degree: text(job.degreeName),
    salaryDesc: text(job.salaryDesc),
    salaryLow: job.salaryLow,
    salaryHigh: job.salaryHigh,
    salaryMonth: job.salaryMonth,
    activeTimeDesc:
      job.activeTimeDesc ??
      job.bossInfo?.activeTimeDesc ??
      job.lastActiveStatus ??
      undefined
  }
}

function compileRegExp(pattern) {
  const source = text(pattern)
  if (!source.trim()) return null
  try {
    // 与旧实现一致：只有纯空白视为未配置，编译时保留原字符串（不去首尾空白）
    return new RegExp(source, 'im')
  } catch {
    return null
  }
}

function matchesJobDetail(job, config) {
  const specs = [
    [config.expectJobNameRegExpStr, job.jobName],
    [config.expectJobTypeRegExpStr, job.positionName],
    [config.expectJobDescRegExpStr, job.description]
  ].filter(([pattern]) => text(pattern).trim())

  // 旧实现按「配置了几个」判定：一个都没配时，EVERY 通过、SOME 不通过。
  // 正常工作流里配置加载会把全空强行改成 EVERY，这里保留旧行为以防配置被绕过。
  if (!specs.length) return config.jobDetailRegExpMatchLogic !== 2

  const results = specs.map(([pattern, value]) => {
    try {
      return new RegExp(text(pattern), 'im').test(value.replace(/\n/g, ''))
    } catch {
      // 非法正则：EVERY 视为通过、SOME 视为不通过——与旧实现逐例一致
      return null
    }
  })

  return config.jobDetailRegExpMatchLogic === 2
    ? results.some((it) => it === true)
    : results.every((it) => it !== false)
}

function getJobSalary(job) {
  if (hasValue(job.salaryDesc)) return parseSalary(job.salaryDesc)
  if (hasValue(job.salaryLow) || hasValue(job.salaryHigh)) {
    return {
      low: Number.isFinite(job.salaryLow) ? job.salaryLow : null,
      high: Number.isFinite(job.salaryHigh) ? job.salaryHigh : null,
      month: Number.isFinite(job.salaryMonth) ? job.salaryMonth : null,
      // 历史行没有 salaryType；resolveJobSalaryType 会在有数值时按类型 1 处理
      type: null
    }
  }
  return null
}

/**
 * @param {object} params
 * @param {object} params.job
 * @param {object} params.config
 * @param {boolean} [params.skipMissingFields]
 * @returns {{matched: boolean, reasons: Array<{code:string,label:string,detail:string}>, skipped: Array<{code:string,label:string}>}}
 */
export function evaluateJobForRegexFilters({ job, config = {}, skipMissingFields = false }) {
  const normalized = normalizeJob(job)
  const reasons = []
  const skipped = []

  const addReason = (code, detail = '') => {
    reasons.push({ code, label: FILTER_REASON_LABELS[code] ?? code, detail })
  }
  const addSkipped = (code) => {
    skipped.push({ code, label: SKIP_REASON_LABELS[code] ?? code })
  }

  // 公司白名单
  const expectCompanies = values(config.expectCompanies)
  if (expectCompanies.length && config.enableCompanyAllowList !== false) {
    const company = normalized.companyName.toLowerCase()
    const allowed = expectCompanies.some((name) => company.includes(name.toLowerCase()))
    if (!allowed) {
      addReason('COMPANY_NOT_ALLOWED', `公司「${normalized.companyName || '未知'}」`)
    }
  }

  // 公司黑名单。旧详情页判定直接拿原文匹配（正则带 i 标志），不预先转小写。
  const blockReg = compileRegExp(config.blockCompanyNameRegExpStr)
  if (blockReg && blockReg.test(normalized.companyName)) {
    addReason('COMPANY_BLOCKED', `公司「${normalized.companyName || '未知'}」`)
  }

  // 城市
  const expectCities = values(config.expectCityList)
  if (expectCities.length) {
    if (!normalized.cityName) {
      if (skipMissingFields) addSkipped('CITY_UNKNOWN')
      else addReason('CITY_MISMATCH', '职位未提供城市')
    } else if (!expectCities.includes(normalized.cityName)) {
      addReason('CITY_MISMATCH', `城市「${normalized.cityName}」`)
    }
  }

  // 工作经验
  const expectWorkExp = values(config.expectWorkExpList)
  if (expectWorkExp.length) {
    if (!normalized.workExp) {
      if (skipMissingFields) addSkipped('WORK_EXP_UNKNOWN')
      else addReason('WORK_EXP_MISMATCH', '职位未提供工作经验')
    } else if (!matchesWorkExperience(normalized.workExp, expectWorkExp)) {
      addReason('WORK_EXP_MISMATCH', `经验「${normalized.workExp}」`)
    }
  }

  // 学历（当前 boss.json 没有独立学历筛选时不会触发；保留给向导/后续配置）
  const expectDegrees = values(config.expectDegreeList)
  if (expectDegrees.length) {
    if (!normalized.degree) {
      if (skipMissingFields) addSkipped('DEGREE_UNKNOWN')
      else addReason('DEGREE_MISMATCH', '职位未提供学历')
    } else if (!expectDegrees.includes(normalized.degree)) {
      addReason('DEGREE_MISMATCH', `学历「${normalized.degree}」`)
    }
  }

  // 职位名称/类型/描述
  if (!matchesJobDetail(normalized, config)) {
    addReason('JOB_DETAIL_MISMATCH')
  }

  // 薪资
  const salaryDimensionEnabled = isSalaryFilterDimensionEnabled({
    ...config,
    allowedTypes: config.expectSalaryTypeList
  })
  if (salaryDimensionEnabled) {
    const jobSalary = getJobSalary(normalized)
    const jobType = jobSalary ? resolveJobSalaryType(jobSalary) : null
    if (jobType === null) {
      // 类型未知不参与类型白名单；只有用户填了期望范围时才按“无法解析”处理
      if (isAnySalaryRangeConfigured({ ...config, allowedTypes: config.expectSalaryTypeList })) {
        if (skipMissingFields) addSkipped('SALARY_UNKNOWN')
        else addReason('SALARY_UNPARSABLE', normalized.salaryDesc || '薪资为空')
      }
    } else if (
      !isSalaryTypeAllowed(jobType, config.expectSalaryTypeList) ||
      !isSalarySuit({
        jobSalary,
        expectLow: config.expectSalaryLow,
        expectHigh: config.expectSalaryHigh,
        calculateWay: config.expectSalaryCalculateWay,
        allowedTypes: config.expectSalaryTypeList,
        typeRangeSource: config
      })
    ) {
      addReason('SALARY_MISMATCH', normalized.salaryDesc || `${jobSalary.low}-${jobSalary.high}K`)
    }
  }

  // 活跃度
  const activeRange = Number(config.markAsNotActiveSelectedTimeRange) || 0
  if (activeRange > 0) {
    if (!hasValue(normalized.activeTimeDesc)) {
      if (skipMissingFields) addSkipped('ACTIVE_UNKNOWN')
      else addReason('BOSS_INACTIVE', '活跃度未知，按最不活跃处理')
    } else if (isBossNotActive(normalized.activeTimeDesc, activeRange)) {
      addReason('BOSS_INACTIVE', `活跃度「${normalized.activeTimeDesc}」`)
    }
  }

  return { matched: reasons.length === 0, reasons, skipped }
}
