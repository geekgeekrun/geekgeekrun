/**
 * BOSS 页面 `__vue__` 读取器与字段白名单。
 *
 * 直接把 `document.querySelector(...).__vue__.jobList` / `.data` / `.currentJob`
 * 交给 `page.evaluate` 会把整个 Vue 响应式对象带过进程边界：里面夹着 `__ob__`、
 * getter、函数、组件引用，甚至循环引用。Playwright 的 JSON 序列化要么变慢、
 * 要么直接失败。
 *
 * 这里在页面函数里显式 `pick` 出 Node 侧真正用到的字段，返回普通对象/数组；
 * 缺字段就是 `undefined`，缺整个对象就返回 `null`/`[]`，由调用方按「无候选/
 * 信息不足」处理。字段列表只列业务消费方需要的字段：
 * - 列表项：筛选、AI 列表 Prompt、公司名/城市/薪资判断；
 * - 详情：持久化（job_info / boss_info / company_info 及其 change log）、
 *   AI 详情 Prompt 与历史变更展示。
 */

export const JOB_LIST_ITEM_FIELDS = Object.freeze([
  'encryptJobId',
  'encryptBossId',
  'brandName',
  'jobName',
  'positionName',
  'jobExperience',
  'degreeName',
  'salaryDesc',
  'cityName'
])

export const JOB_DETAIL_JOB_INFO_FIELDS = Object.freeze([
  'encryptId',
  'encryptUserId',
  'invalidStatus',
  'jobName',
  'position',
  'positionName',
  'location',
  'locationName',
  'experienceName',
  'degreeName',
  'jobType',
  'proxyJob',
  'proxyType',
  'salaryDesc',
  'payTypeDesc',
  'postDescription',
  'recruitmentCountDesc',
  'encryptAddressId',
  'address',
  'longitude',
  'latitude',
  'staticMapUrl',
  'pcStaticMapUrl',
  'overseasAddressList',
  'overseasInfo',
  'showSkills',
  'anonymous',
  'jobStatusDesc'
])

export const JOB_DETAIL_BOSS_INFO_FIELDS = Object.freeze([
  'encryptBossId',
  'encryptUserId',
  'name',
  'title',
  'activeTimeDesc',
  'brandName',
  'bossOnline',
  'certificated',
  'tiny',
  'large'
])

export const JOB_DETAIL_BRAND_COM_INFO_FIELDS = Object.freeze([
  'encryptBrandId',
  'brandName',
  'customerBrandName',
  'stage',
  'stageName',
  'scale',
  'scaleName',
  'industry',
  'industryName',
  'labels',
  'introduce',
  'logo'
])

/** `currentJob` 只需要列表/详情跨读时用到的字段。 */
export const JOB_CURRENT_ITEM_FIELDS = Object.freeze([
  'encryptJobId',
  'encryptBossId',
  'brandName',
  'jobExperience',
  'degreeName',
  'salaryDesc',
  'cityName'
])

/** 页面函数：只返回 JOB_LIST_ITEM_FIELDS 里的字段。 */
export function readJobListFromPage(fields) {
  const list = document.querySelector('.page-jobs-main')?.__vue__?.jobList
  if (!Array.isArray(list)) return []
  return list.map((job) => {
    const out = {}
    for (const key of fields) {
      if (job?.[key] !== undefined) out[key] = job[key]
    }
    return out
  })
}

/** 页面函数：当前选中的列表项。 */
export function readCurrentJobFromPage(fields) {
  const job = document.querySelector('.page-jobs-main')?.__vue__?.currentJob
  if (!job) return null
  const out = {}
  for (const key of fields) {
    if (job?.[key] !== undefined) out[key] = job[key]
  }
  return out
}

/** 页面函数：详情页的 `{ jobInfo, bossInfo, brandComInfo }` 白名单副本。 */
export function readJobDetailFromPage(fieldsByGroup) {
  const data = document.querySelector('.job-detail-box')?.__vue__?.data
  if (!data) return null
  const pick = (source, fields) => {
    const out = {}
    for (const key of fields) {
      if (source?.[key] !== undefined) out[key] = source[key]
    }
    return out
  }
  return {
    jobInfo: pick(data.jobInfo, fieldsByGroup.jobInfo),
    bossInfo: pick(data.bossInfo, fieldsByGroup.bossInfo),
    brandComInfo: pick(data.brandComInfo, fieldsByGroup.brandComInfo)
  }
}
