/**
 * 把一次自动开聊**实际生效**的筛选条件整理成可持久化的快照对象。
 *
 * 只收「会参与筛选/标记判定」的字段，不把整份 boss.json 原样倒进去：那份文件里
 * 还有界面状态、旺旺时间等与筛选无关的内容，混进来会让「同一份条件」无法去重。
 *
 * 注意：这里不要放时间戳/运行 id 之类的易变值——快照按内容 sha256 去重，
 * 放进去等于每次都生成新 id。
 */

function sortStrings(values) {
  return Array.isArray(values) ? [...values].sort() : values
}

function sortNumbers(values) {
  return Array.isArray(values) ? [...values].map(Number).sort((a, b) => a - b) : values
}

/**
 * @param {object} input 调用方传入的**已生效**变量（见 index.mjs 的调用点）
 * @returns {object}
 */
export function buildFilterConditionSnapshot(input) {
  const llmPrompt =
    typeof input.jobFilterLlmPrompt === 'string' ? input.jobFilterLlmPrompt.trim() : ''
  const matchType = input.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  const useResume = input.jobFilterUseResume === true
  const resumeHash =
    typeof input.jobFilterResumeHash === 'string' ? input.jobFilterResumeHash : ''
  return {
    schemaVersion: 4,
    llmFilter: {
      matchType,
      enabled: matchType === 'ai' && llmPrompt.length > 0,
      prompt: llmPrompt,
      useResume,
      // 只记录摘要，不写简历正文
      resumeHash
    },
    sources: (input.normalizedJobSource ?? []).map((it) => ({ ...it })),
    jobDetail: {
      nameRegExp: input.expectJobNameRegExpStr ?? '',
      typeRegExp: input.expectJobTypeRegExpStr ?? '',
      descRegExp: input.expectJobDescRegExpStr ?? '',
      legacyRegExp: input.expectJobRegExpStr ?? '',
      matchLogic: input.jobDetailRegExpMatchLogic ?? null,
      notMatchStrategy: input.jobNotMatchStrategy ?? null
    },
    city: {
      values: sortStrings(input.expectCityList),
      notMatchStrategy: input.expectCityNotMatchStrategy ?? null,
      scope: input.strategyScopeOptionWhenMarkJobCityNotMatch ?? null
    },
    salary: {
      allowedTypes: sortNumbers(input.expectSalaryTypeList),
      low: input.expectSalaryLow ?? null,
      high: input.expectSalaryHigh ?? null,
      calculateWay: input.expectSalaryCalculateWay ?? null,
      monthYuan: {
        low: input.expectSalaryMonthYuanLow ?? null,
        high: input.expectSalaryMonthYuanHigh ?? null
      },
      weekYuan: {
        low: input.expectSalaryWeekYuanLow ?? null,
        high: input.expectSalaryWeekYuanHigh ?? null
      },
      dayYuan: {
        low: input.expectSalaryDayYuanLow ?? null,
        high: input.expectSalaryDayYuanHigh ?? null
      },
      hourYuan: {
        low: input.expectSalaryHourYuanLow ?? null,
        high: input.expectSalaryHourYuanHigh ?? null
      },
      enabled: !!input.isSalaryFilterEnabled,
      notMatchStrategy: input.expectSalaryNotMatchStrategy ?? null,
      scope: input.strategyScopeOptionWhenMarkSalaryNotMatch ?? null
    },
    workExp: {
      values: sortStrings(input.expectWorkExpList),
      notMatchStrategy: input.expectWorkExpNotMatchStrategy ?? null,
      scope: input.strategyScopeOptionWhenMarkJobWorkExpNotMatch ?? null
    },
    company: {
      allowList: sortStrings(input.targetCompanyList),
      allowListEnabled: !!input.enableCompanyAllowList,
      blockNameRegExp: input.blockCompanyNameRegExpStr ?? '',
      blockStrategy: input.blockCompanyNameRegMatchStrategy ?? null
    },
    active: {
      rangeIndex: input.markAsNotActiveSelectedTimeRange ?? null,
      rangeText: input.activeTimeRangeText ?? null,
      strategy: input.jobNotActiveStrategy ?? null
    },
    combine: {
      type: input.combineRecommendJobFilterType ?? null,
      any: input.anyCombineRecommendJobFilter ?? null,
      static: input.staticCombineRecommendJobFilterConditions ?? [],
      skipEmpty: !!input.isSkipEmptyConditionForCombineRecommendJobFilter
    }
  }
}
