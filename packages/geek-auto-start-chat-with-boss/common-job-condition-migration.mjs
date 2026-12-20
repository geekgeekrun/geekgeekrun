/**
 * 已退役的「公共职位筛选条件」的遗留值解析。
 *
 * 纯函数，不碰文件系统：运行时迁移与 UI 主进程回填共用同一套字段组映射，
 * 避免两处各写一份、改一处漏一处。调用方负责读取/写盘。
 */

export const COMMON_CONFIG_FIELD_GROUPS = Object.freeze({
  city: (shared) => ({
    expectCityList: Array.isArray(shared.expectCityList) ? shared.expectCityList : []
  }),
  salary: (shared) => ({
    expectSalaryCalculateWay: shared.expectSalaryCalculateWay ?? 1,
    expectSalaryLow: shared.expectSalaryLow ?? null,
    expectSalaryHigh: shared.expectSalaryHigh ?? null
  }),
  jobDetail: (shared) => ({
    jobDetailRegExpMatchLogic: shared.jobDetailRegExpMatchLogic ?? 1,
    expectJobNameRegExpStr: shared.expectJobNameRegExpStr ?? '',
    expectJobTypeRegExpStr: shared.expectJobTypeRegExpStr ?? '',
    expectJobDescRegExpStr: shared.expectJobDescRegExpStr ?? ''
  }),
  blockCompanyNameRegExpStr: (shared) => ({
    blockCompanyNameRegExpStr: shared.blockCompanyNameRegExpStr ?? ''
  })
})

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function getEnabledCommonConfigGroups(switches) {
  if (!isPlainObject(switches)) return []
  return Object.keys(COMMON_CONFIG_FIELD_GROUPS).filter((key) => !!switches[key])
}

export function isCommonConfigCompaniesEnabled(switches) {
  return isPlainObject(switches) && !!switches.expectCompanies
}

export function normalizeCommonConfigCompanies(shared) {
  return Array.isArray(shared?.expectCompanies)
    ? shared.expectCompanies
        .filter((it) => typeof it === 'string')
        .map((it) => it.trim())
        .filter(Boolean)
    : []
}

/**
 * 把共享值解析进一份**新的** boss 配置；不修改入参，也不写盘。
 *
 * @returns {{
 *   bossConfig: Record<string, unknown>,
 *   groups: string[],
 *   useCommonCompanies: boolean,
 *   applied: boolean,
 *   companiesApplied: boolean
 * }}
 * `companiesApplied` 为 true 表示 `bossConfig.expectCompanies` 已被共享值覆盖。
 */
export function applyLegacyCommonConfig(bossConfig, sharedConfig) {
  const switches = bossConfig?.fieldsForUseCommonConfig
  const groups = getEnabledCommonConfigGroups(switches)
  const useCommonCompanies = isCommonConfigCompaniesEnabled(switches)
  const shared = isPlainObject(sharedConfig) ? sharedConfig : null
  const resolved = { ...bossConfig }

  if (shared) {
    for (const group of groups) {
      Object.assign(resolved, COMMON_CONFIG_FIELD_GROUPS[group](shared))
    }
    if (useCommonCompanies) {
      resolved.expectCompanies = normalizeCommonConfigCompanies(shared)
    }
  }

  return {
    bossConfig: resolved,
    groups,
    useCommonCompanies,
    applied: !!shared,
    companiesApplied: useCommonCompanies && !!shared
  }
}
