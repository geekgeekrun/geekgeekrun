import {
  ACTIVE_TIME_RANGE_LABELS,
  RULE_FIELD_UNAVAILABLE_REASONS
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'

export const RULE_PREVIEW_LABELS: Record<string, string> = {
  expectCompanies: '期望投递公司',
  blockCompanyNameRegExpStr: '不希望投递公司正则',
  expectCityList: '工作地',
  expectSalaryLow: '薪资下限',
  expectSalaryHigh: '薪资上限',
  expectSalaryCalculateWay: '薪资计算方式',
  expectWorkExpList: '工作经验',
  jobDetailRegExpMatchLogic: '职位详情正则匹配逻辑',
  expectJobNameRegExpStr: '职位名称正则',
  expectJobTypeRegExpStr: '职位类型正则',
  expectJobDescRegExpStr: '职位描述正则',
  markAsNotActiveSelectedTimeRange: '不活跃时间'
}

/** 薪资单位随计算方式变：月薪是 K，年包是万元。 */
function resolveSalaryUnit(fields: Record<string, unknown>): string {
  return Number(fields.expectSalaryCalculateWay) === 2 ? '万' : 'K'
}

export function describeGeneratedRuleFields(fields: Record<string, unknown>) {
  const salaryUnit = resolveSalaryUnit(fields)
  return Object.entries(fields).map(([key, value]) => {
    let display: string
    let unavailable = false
    const unavailableReason = RULE_FIELD_UNAVAILABLE_REASONS[key]
    if (value === null || value === undefined || value === '') {
      unavailable = Boolean(unavailableReason)
      display = unavailableReason ?? '未设置'
    } else if (Array.isArray(value)) {
      if (value.length) {
        display = value.join('、')
      } else {
        unavailable = Boolean(unavailableReason)
        display = unavailableReason ?? '未设置'
      }
    } else if (key === 'expectSalaryCalculateWay') {
      display = Number(value) === 2 ? '年包' : '月薪'
    } else if (key === 'expectSalaryLow' || key === 'expectSalaryHigh') {
      display = `${value}${salaryUnit}`
    } else if (key === 'jobDetailRegExpMatchLogic') {
      display = Number(value) === 2 ? '任一匹配' : '全部匹配'
    } else if (key === 'markAsNotActiveSelectedTimeRange') {
      display = ACTIVE_TIME_RANGE_LABELS[Number(value)] ?? String(value)
    } else {
      display = String(value)
    }
    return { key, label: RULE_PREVIEW_LABELS[key] ?? key, value: display, unavailable }
  })
}
