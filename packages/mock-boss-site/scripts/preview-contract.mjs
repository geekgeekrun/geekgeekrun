#!/usr/bin/env node
/**
 * 筛选预览的契约检查（不启动浏览器）。
 *
 * 用固定职位 + 固定配置验证：
 * - 白名单命中 → 会开聊
 * - 黑名单命中 → 标记不合适（BOSS 标记）
 * - 白名单未命中且无列表可标记条件 → 跳过、不打开详情
 * - 城市不匹配且策略为标记 + ALL_JOB → 打开详情并标记
 * - AI 模式 → 本地无法判定
 * - 公司高亮的绿/红片段与 HTML 转义
 */
import assert from 'node:assert/strict'
import { buildFilterPreview } from '../server/filter-preview.mjs'
import {
  highlightCompanyName,
  highlightRegex,
  highlightWhole
} from '../src/utils/filter-highlight.mjs'

const job = {
  listItem: {
    encryptJobId: 'mock-job-0001',
    encryptBossId: 'mock-boss-0001',
    encryptBrandId: 'mock-brand-0001',
    jobName: '前端开发工程师',
    positionName: '前端开发工程师',
    salaryDesc: '30-50K·16薪',
    cityName: '北京',
    jobExperience: '3-5年',
    degreeName: '本科',
    brandName: '字节跳动',
    brandStageName: 'C轮',
    brandIndustry: '互联网',
    brandScaleName: '1000-9999人',
    areaDistrict: '北京',
    businessDistrict: '海淀区',
    skills: []
  },
  detail: {
    jobInfo: {
      encryptId: 'mock-job-0001',
      encryptUserId: 'mock-boss-0001',
      jobName: '前端开发工程师',
      positionName: '前端开发工程师',
      salaryDesc: '30-50K·16薪',
      locationName: '北京',
      experienceName: '3-5年',
      degreeName: '本科',
      postDescription: 'Vue3 前端开发'
    },
    bossInfo: {
      name: '招聘者',
      title: 'HR',
      activeTimeDesc: '刚刚活跃',
      brandName: '字节跳动'
    },
    brandComInfo: {
      encryptBrandId: 'mock-brand-0001',
      brandName: '字节跳动',
      stageName: 'C轮',
      scaleName: '1000-9999人',
      industryName: '互联网',
      introduce: '',
      logo: ''
    }
  }
}

function config(overrides = {}) {
  return {
    jobFilterMatchType: 'regex',
    enableCompanyAllowList: true,
    expectCompanies: ['字节'],
    blockCompanyNameRegExpStr: '',
    expectCityList: [],
    expectWorkExpList: [],
    expectSalaryLow: null,
    expectSalaryHigh: null,
    expectSalaryCalculateWay: 1,
    expectJobNameRegExpStr: '',
    expectJobTypeRegExpStr: '',
    expectJobDescRegExpStr: '',
    jobDetailRegExpMatchLogic: 1,
    markAsNotActiveSelectedTimeRange: 0,
    jobNotMatchStrategy: 1,
    jobNotActiveStrategy: 1,
    expectCityNotMatchStrategy: 3,
    expectWorkExpNotMatchStrategy: 1,
    expectSalaryNotMatchStrategy: 1,
    blockCompanyNameRegMatchStrategy: 1,
    strategyScopeOptionWhenMarkJobCityNotMatch: 2,
    strategyScopeOptionWhenMarkJobWorkExpNotMatch: 2,
    strategyScopeOptionWhenMarkSalaryNotMatch: 2,
    ...overrides
  }
}

function previewOf(cfg) {
  return buildFilterPreview([job], cfg).previews['mock-job-0001']
}

const allowed = previewOf(config())
assert.equal(allowed.action, 'chat')
assert.equal(allowed.willOpenDetail, true)
assert.equal(allowed.reasons.length, 0)

const blocked = previewOf(config({ blockCompanyNameRegExpStr: '跳动' }))
assert.equal(blocked.action, 'mark')
assert.equal(blocked.markOp, 1)
assert.equal(blocked.markConditionLabel, '公司名称')
assert.equal(blocked.markReasonCode, 7)
assert.equal(blocked.markReasonLabel, '公司名称不匹配')
assert.equal(blocked.markOpLabel, '在 BOSS 直聘上标记（BOSS 推荐新职位置换）')
assert.ok(blocked.reasons.some((reason) => reason.code === 'COMPANY_BLOCKED'))

// 处置方式随当前列表变化：详情页的「不合适」入口只在期望推荐 tab 出现，
// 推荐 / 搜索列表下配置成 BOSS 标记时，脚本会降级为本地标记。
const blockedInRecommend = buildFilterPreview(
  [job],
  config({ blockCompanyNameRegExpStr: '跳动' }),
  'recommend'
).previews['mock-job-0001']
assert.equal(blockedInRecommend.action, 'mark')
assert.equal(blockedInRecommend.markOp, 2)
assert.equal(blockedInRecommend.configuredMarkOp, 1)
assert.equal(blockedInRecommend.markOpLabel, '在本地数据库标记（7 天内再遇到直接跳过）')
assert.ok(blockedInRecommend.markOpFallbackNote)

const blockedInSearch = buildFilterPreview(
  [job],
  config({ blockCompanyNameRegExpStr: '跳动' }),
  'search'
).previews['mock-job-0001']
assert.equal(blockedInSearch.markOp, 2)
assert.ok(blockedInSearch.markOpFallbackNote)

// 本地策略本来就是本地标记，任何列表下都不算降级
const localInExpect = buildFilterPreview(
  [job],
  config({ blockCompanyNameRegExpStr: '跳动', blockCompanyNameRegMatchStrategy: 2 }),
  'expect'
).previews['mock-job-0001']
assert.equal(localInExpect.markOp, 2)
assert.equal(localInExpect.markOpFallbackNote, null)

const noOpMark = previewOf(
  config({ blockCompanyNameRegExpStr: '跳动', blockCompanyNameRegMatchStrategy: 3 })
)
assert.equal(noOpMark.action, 'skip')
assert.equal(noOpMark.markOp, 3)
assert.equal(noOpMark.markOpLabel, '仅在本次运行记录（本次再遇到直接跳过）')

const notAllowed = previewOf(config({ expectCompanies: ['腾讯'] }))
assert.equal(notAllowed.action, 'skip')
assert.equal(notAllowed.willOpenDetail, false)
assert.ok(notAllowed.reasons.some((reason) => reason.code === 'COMPANY_NOT_ALLOWED'))

const cityMark = previewOf(
  config({
    expectCityList: ['上海'],
    expectCityNotMatchStrategy: 1,
    strategyScopeOptionWhenMarkJobCityNotMatch: 1
  })
)
assert.equal(cityMark.action, 'mark')
assert.equal(cityMark.willOpenDetail, true)
assert.equal(cityMark.markConditionLabel, '工作城市')
assert.equal(cityMark.markReasonCode, 4)
assert.equal(cityMark.markReasonLabel, '工作地不合适')
assert.ok(cityMark.reasons.some((reason) => reason.code === 'CITY_MISMATCH'))

const fieldMatches = previewOf(
  config({
    expectJobNameRegExpStr: '前端',
    expectJobTypeRegExpStr: '前端开发',
    expectJobDescRegExpStr: 'Vue3',
    expectCityList: ['上海'],
    expectWorkExpList: ['3-5年'],
    expectSalaryLow: 20,
    expectSalaryHigh: 40,
    expectSalaryCalculateWay: 1,
    expectCompanies: ['字节'],
    blockCompanyNameRegExpStr: '跳动'
  })
).fieldMatches
assert.deepEqual(fieldMatches, {
  jobName: true,
  jobType: true,
  jobDesc: true,
  city: false,
  experience: true,
  salary: true,
  companyAllow: true,
  companyBlock: true,
  active: null
})

const noFilterMatches = previewOf(
  config({
    expectJobNameRegExpStr: '',
    expectJobTypeRegExpStr: '',
    expectJobDescRegExpStr: '',
    expectCityList: [],
    expectWorkExpList: [],
    expectSalaryLow: null,
    expectSalaryHigh: null,
    expectSalaryTypeList: [1, 2, 3, 4, 5],
    expectCompanies: [],
    blockCompanyNameRegExpStr: ''
  })
).fieldMatches
assert.deepEqual(noFilterMatches, {
  jobName: null,
  jobType: null,
  jobDesc: null,
  city: null,
  experience: null,
  salary: null,
  companyAllow: null,
  companyBlock: null,
  active: null
})

// 多计薪方式：默认只勾月薪 K 时日薪职位不通过；勾选类型 4 后才按元/天比较
const dayJob = {
  ...job,
  listItem: { ...job.listItem, salaryDesc: '1000-1200元/天' },
  detail: {
    ...job.detail,
    jobInfo: { ...job.detail.jobInfo, salaryDesc: '1000-1200元/天' }
  }
}
const dayDefault = buildFilterPreview([dayJob], config()).previews['mock-job-0001']
assert.equal(dayDefault.fieldMatches.salary, false)
assert.ok(dayDefault.reasons.some((reason) => reason.code === 'SALARY_MISMATCH'))

const dayAllowed = buildFilterPreview(
  [dayJob],
  config({
    expectSalaryTypeList: [4],
    expectSalaryDayYuanLow: 1000,
    expectSalaryDayYuanHigh: 1200
  })
).previews['mock-job-0001']
assert.equal(dayAllowed.fieldMatches.salary, true)

// 五种计薪方式：区间相交 → 开聊；区间不相交 → 按策略跳过；未勾选 → 薪资不合适
const salaryCases = [
  {
    type: 1,
    desc: '20-35K',
    range: { expectSalaryLow: 30, expectSalaryHigh: 40 },
    miss: { expectSalaryLow: 36, expectSalaryHigh: 50 }
  },
  {
    type: 2,
    desc: '10000-15000元/月',
    range: { expectSalaryMonthYuanLow: 12000, expectSalaryMonthYuanHigh: 20000 },
    miss: { expectSalaryMonthYuanLow: 15001, expectSalaryMonthYuanHigh: 30000 }
  },
  {
    type: 3,
    desc: '1000-1200元/周',
    range: { expectSalaryWeekYuanLow: 1100, expectSalaryWeekYuanHigh: 1500 },
    miss: { expectSalaryWeekYuanLow: 1201, expectSalaryWeekYuanHigh: 2000 }
  },
  {
    type: 4,
    desc: '1000-1200元/天',
    range: { expectSalaryDayYuanLow: 1100, expectSalaryDayYuanHigh: 1500 },
    miss: { expectSalaryDayYuanLow: 1201, expectSalaryDayYuanHigh: 2000 }
  },
  {
    type: 5,
    desc: '100-500元/时',
    range: { expectSalaryHourYuanLow: 300, expectSalaryHourYuanHigh: 800 },
    miss: { expectSalaryHourYuanLow: 501, expectSalaryHourYuanHigh: 1000 }
  }
]

for (const { type, desc, range, miss } of salaryCases) {
  const typedJob = {
    ...job,
    listItem: { ...job.listItem, salaryDesc: desc },
    detail: {
      ...job.detail,
      jobInfo: { ...job.detail.jobInfo, salaryDesc: desc }
    }
  }
  const matched = buildFilterPreview(
    [typedJob],
    config({
      expectSalaryTypeList: [type],
      expectSalaryNotMatchStrategy: 3,
      ...range
    })
  ).previews['mock-job-0001']
  assert.equal(matched.fieldMatches.salary, true, `${desc} should match salary`)
  assert.equal(matched.action, 'chat', `${desc} should chat`)

  const mismatched = buildFilterPreview(
    [typedJob],
    config({
      expectSalaryTypeList: [type],
      expectSalaryNotMatchStrategy: 3,
      ...miss
    })
  ).previews['mock-job-0001']
  assert.equal(mismatched.fieldMatches.salary, false, `${desc} should not match salary`)
  assert.equal(mismatched.action, 'skip', `${desc} should skip on salary mismatch`)
  assert.ok(
    mismatched.reasons.some((reason) => reason.code === 'SALARY_MISMATCH'),
    `${desc} should report SALARY_MISMATCH`
  )

  if (type !== 1) {
    const notAllowed = buildFilterPreview([typedJob], config()).previews['mock-job-0001']
    assert.equal(notAllowed.fieldMatches.salary, false, `${desc} should fail default [1]`)
    assert.ok(
      notAllowed.reasons.some((reason) => reason.code === 'SALARY_MISMATCH'),
      `${desc} should report SALARY_MISMATCH under default [1]`
    )
  }
}

// 薪资不匹配的三种策略与标注范围
const salaryMismatchConfig = (overrides = {}) =>
  config({
    expectSalaryTypeList: [1],
    expectSalaryLow: 20,
    expectSalaryHigh: 35,
    ...overrides
  })
const salaryBossMark = buildFilterPreview(
  [dayJob],
  salaryMismatchConfig({
    expectSalaryNotMatchStrategy: 1,
    strategyScopeOptionWhenMarkSalaryNotMatch: 1
  })
).previews['mock-job-0001']
assert.equal(salaryBossMark.action, 'mark')
assert.equal(salaryBossMark.markOp, 1)
assert.equal(salaryBossMark.markCondition, 'salary')
assert.equal(salaryBossMark.markConditionLabel, '薪资')
assert.equal(salaryBossMark.markReasonCode, 6)
assert.equal(salaryBossMark.markReasonLabel, '薪资不合适')

const salaryLocalMark = buildFilterPreview(
  [dayJob],
  salaryMismatchConfig({
    expectSalaryNotMatchStrategy: 2,
    strategyScopeOptionWhenMarkSalaryNotMatch: 1
  })
).previews['mock-job-0001']
assert.equal(salaryLocalMark.action, 'mark')
assert.equal(salaryLocalMark.markOp, 2)

const salaryBossMarkInRecommend = buildFilterPreview(
  [dayJob],
  salaryMismatchConfig({
    expectSalaryNotMatchStrategy: 1,
    strategyScopeOptionWhenMarkSalaryNotMatch: 1
  }),
  'recommend'
).previews['mock-job-0001']
assert.equal(salaryBossMarkInRecommend.action, 'mark')
assert.equal(salaryBossMarkInRecommend.configuredMarkOp, 1)
assert.equal(salaryBossMarkInRecommend.markOp, 2)
assert.ok(salaryBossMarkInRecommend.markOpFallbackNote)

// 类型 1 年包：30-50K·16薪 = 48-80 万/年
const annualJob = {
  ...job,
  listItem: { ...job.listItem, salaryDesc: '30-50K·16薪' },
  detail: {
    ...job.detail,
    jobInfo: { ...job.detail.jobInfo, salaryDesc: '30-50K·16薪' }
  }
}
const annualMatched = buildFilterPreview(
  [annualJob],
  config({
    expectSalaryTypeList: [1],
    expectSalaryCalculateWay: 2,
    expectSalaryLow: 48,
    expectSalaryHigh: 80,
    expectSalaryNotMatchStrategy: 3
  })
).previews['mock-job-0001']
assert.equal(annualMatched.fieldMatches.salary, true)
assert.equal(annualMatched.action, 'chat')

const annualMissed = buildFilterPreview(
  [annualJob],
  config({
    expectSalaryTypeList: [1],
    expectSalaryCalculateWay: 2,
    expectSalaryLow: 81,
    expectSalaryHigh: 90,
    expectSalaryNotMatchStrategy: 3
  })
).previews['mock-job-0001']
assert.equal(annualMissed.fieldMatches.salary, false)
assert.ok(annualMissed.reasons.some((reason) => reason.code === 'SALARY_MISMATCH'))

const salaryNoop = buildFilterPreview(
  [dayJob],
  salaryMismatchConfig({
    expectSalaryNotMatchStrategy: 3,
    strategyScopeOptionWhenMarkSalaryNotMatch: 1
  })
).previews['mock-job-0001']
assert.equal(salaryNoop.action, 'skip')
assert.equal(salaryNoop.markOp, 3)

// 薪资标记只在 ALL_JOB 范围下能从列表阶段进入详情；公司未命中白名单时也不能进详情
const salaryScopeSkipped = buildFilterPreview(
  [dayJob],
  salaryMismatchConfig({
    expectCompanies: ['腾讯'],
    expectSalaryNotMatchStrategy: 1,
    strategyScopeOptionWhenMarkSalaryNotMatch: 2
  })
).previews['mock-job-0001']
assert.equal(salaryScopeSkipped.action, 'skip')
assert.equal(salaryScopeSkipped.willOpenDetail, false)
assert.equal(salaryScopeSkipped.markOp, null)
assert.ok(salaryScopeSkipped.reasons.some((reason) => reason.code === 'SALARY_MISMATCH'))

// 类型未知：没填范围时放行、不判定；填了范围时只跳过、不标记
const negotiableJob = {
  ...job,
  listItem: { ...job.listItem, salaryDesc: '面议' },
  detail: { ...job.detail, jobInfo: { ...job.detail.jobInfo, salaryDesc: '面议' } }
}
const negotiableNoRange = buildFilterPreview([negotiableJob], config()).previews['mock-job-0001']
assert.equal(negotiableNoRange.fieldMatches.salary, null)
assert.equal(negotiableNoRange.action, 'chat')

const negotiableWithRange = buildFilterPreview(
  [negotiableJob],
  config({ expectSalaryLow: 20, expectSalaryHigh: 35 })
).previews['mock-job-0001']
assert.equal(negotiableWithRange.fieldMatches.salary, false)
assert.equal(negotiableWithRange.action, 'skip')
assert.equal(negotiableWithRange.markOp, 3)
assert.ok(negotiableWithRange.reasons.some((reason) => reason.code === 'SALARY_UNPARSABLE'))

// 活跃状态：配置了筛选才判定；没给活跃文案时返回 null（没有文本可高亮）
const activeSuit = previewOf(config({ markAsNotActiveSelectedTimeRange: 3 })).fieldMatches.active
assert.equal(activeSuit, true)

const activeNotSuit = buildFilterPreview(
  [
    {
      ...job,
      detail: {
        ...job.detail,
        bossInfo: { ...job.detail.bossInfo, activeTimeDesc: '半年前活跃' }
      }
    }
  ],
  config({ markAsNotActiveSelectedTimeRange: 3 })
).previews['mock-job-0001'].fieldMatches.active
assert.equal(activeNotSuit, false)

const activeUnknown = buildFilterPreview(
  [
    {
      ...job,
      detail: {
        ...job.detail,
        bossInfo: { ...job.detail.bossInfo, activeTimeDesc: null }
      }
    }
  ],
  config({ markAsNotActiveSelectedTimeRange: 3 })
).previews['mock-job-0001'].fieldMatches.active
assert.equal(activeUnknown, null)

const ai = buildFilterPreview([job], config({ jobFilterMatchType: 'ai' }))
assert.equal(ai.mode, 'ai')
assert.equal(ai.previews['mock-job-0001'].action, 'unknown')
assert.equal(ai.previews['mock-job-0001'].willOpenDetail, null)

// 工作经验特殊文案：在校生 -> x天/周 x个月，应届生 -> 在校/应届
const withExperience = (experienceName) => ({
  ...job,
  listItem: { ...job.listItem, jobExperience: experienceName },
  detail: {
    ...job.detail,
    jobInfo: { ...job.detail.jobInfo, experienceName }
  }
})
const inSchool = buildFilterPreview(
  [withExperience('4天/周 3个月')],
  config({ expectWorkExpList: ['在校生'] })
).previews['mock-job-0001']
assert.equal(inSchool.fieldMatches.experience, true)
assert.equal(inSchool.action, 'chat')

const inSchoolUnderFresh = buildFilterPreview(
  [withExperience('4天/周 3个月')],
  config({ expectWorkExpList: ['应届生'] })
).previews['mock-job-0001']
assert.equal(inSchoolUnderFresh.fieldMatches.experience, false)
assert.ok(inSchoolUnderFresh.reasons.some((reason) => reason.code === 'WORK_EXP_MISMATCH'))

const fresh = buildFilterPreview(
  [withExperience('在校/应届')],
  config({ expectWorkExpList: ['应届生'] })
).previews['mock-job-0001']
assert.equal(fresh.fieldMatches.experience, true)
assert.equal(fresh.action, 'chat')

// AI 模式对五种薪资类型都不做本地判定：全部返回 unknown，不标记、不跳过
for (const desc of [
  '20-35K',
  '10000-15000元/月',
  '1000-1200元/周',
  '1000-1200元/天',
  '100-500元/时',
  '面议'
]) {
  const typedJob = {
    ...job,
    listItem: { ...job.listItem, salaryDesc: desc },
    detail: {
      ...job.detail,
      jobInfo: { ...job.detail.jobInfo, salaryDesc: desc }
    }
  }
  const preview = buildFilterPreview(
    [typedJob],
    config({
      jobFilterMatchType: 'ai',
      expectSalaryTypeList: [4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200
    })
  ).previews['mock-job-0001']
  assert.equal(preview.action, 'unknown', `${desc} should be AI-unknown`)
  assert.equal(preview.willOpenDetail, null, `${desc} should not decide detail`)
  assert.equal(preview.markOp, null, `${desc} should not mark locally`)
  assert.deepEqual(preview.reasons, [], `${desc} should not produce local reasons`)
}

const highlighted = highlightCompanyName('字节跳动', {
  expectCompanies: ['字节'],
  blockCompanyNameRegExpStr: '跳动'
})
assert.ok(highlighted.includes('filter-hl-hit'))
assert.ok(highlighted.includes('filter-hl-miss'))
assert.ok(highlighted.includes('>跳动</span>'))
assert.ok(
  highlightCompanyName('字节跳动', { expectCompanies: ['腾讯'] }).includes('filter-hl-miss')
)
assert.ok(highlightCompanyName('A<B>', {}).includes('A&lt;B&gt;'))

const regexHit = highlightRegex('前端开发工程师', '前端', true)
assert.ok(regexHit.includes('filter-hl-hit'))
assert.ok(regexHit.includes('>前端</span>'))
assert.ok(highlightRegex('Java开发', '前端', false).includes('filter-hl-miss'))
assert.equal(highlightRegex('Java开发', '', null), 'Java开发')
assert.ok(highlightWhole('北京', true).includes('filter-hl-hit'))
assert.ok(highlightWhole('北京', false).includes('filter-hl-miss'))
assert.equal(highlightWhole('北京', null), '北京')

console.log('筛选预览契约检查通过')
