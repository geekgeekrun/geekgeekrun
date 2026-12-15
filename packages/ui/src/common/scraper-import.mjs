// Adapter for eatmoreduck/boss-zhipin-scraper JSON and CSV (up to v2.4.0 / 1614843).
// Read exported data only; no browser, network, or messaging actions.
import { parseCompanySize } from '@geekgeekrun/utils/job-values.cjs'

const text = value => typeof value === 'string' && value.trim() ? value.trim() : null
const stableId = value => {
  const id = text(value)
  return id && /^[A-Za-z0-9_~.-]+$/.test(id) && id.length <= 200 ? id : null
}
function linkedId(value) {
  if (!text(value)) return null
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || !['www.zhipin.com', 'zhipin.com'].includes(url.hostname) || url.username || url.password)
      return null
    const match = url.pathname.match(/^\/job_detail\/([^/]+)\.html$/)
    return match ? stableId(decodeURIComponent(match[1])) : null
  } catch { return null }
}
export function scraperCapturedAt(value) {
  const date = text(value)
  // The scraper often writes a local timestamp without an offset. Preserve it
  // as source text; it is neither a UTC capture time nor a publication date.
  return date && date.length <= 80 && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(date) &&
    Number.isFinite(Date.parse(date)) ? date : null
}

const DEGREE_TAGS = new Set(['初中及以下', '中专/中技', '高中', '大专', '本科', '硕士', '博士', '学历不限'])
const TAG_NOISE = new Set(['BOSS直聘', 'boss', 'BOSS', '来自BOSS直聘', '金', '金币', '...'])
const COMPANY_SPLIT_RE = /[,，、\r\n]+/

function splitTagValues(raw) {
  if (!raw) return []
  const items = Array.isArray(raw) ? raw : String(raw).replace(/｜/g, '|').split('|')
  return items.map(item => String(item ?? '').trim()).filter(Boolean)
}
function isExperienceTag(tag) {
  return tag.includes('年') || ['应届', '应届生', '在校生', '在校/应届', '在校生/应届生', '经验不限', '不限经验'].includes(tag)
}
function isDegreeTag(tag) {
  return DEGREE_TAGS.has(tag)
}
function parseTagFields(record) {
  let experienceName = null
  let degreeName = null
  const skillSet = new Map()
  const addSkill = (raw) => {
    const token = String(raw ?? '').trim()
    if (!token || token.length < 2 || token.length > 40) return
    if (isExperienceTag(token) || isDegreeTag(token) || TAG_NOISE.has(token)) return
    const key = token.toLowerCase()
    if (!skillSet.has(key)) skillSet.set(key, token)
  }
  for (const tag of [...splitTagValues(record.tags), ...splitTagValues(record.tags_list)]) {
    if (!experienceName && isExperienceTag(tag)) experienceName = tag
    else if (!degreeName && isDegreeTag(tag)) degreeName = tag
    else addSkill(tag)
  }
  for (const field of ['skills', 'skill_tags', 'job_labels']) {
    for (const tag of splitTagValues(record[field])) addSkill(tag)
  }
  const importSkillTags = skillSet.size ? [...skillSet.values()].join(' | ') : null
  return { experienceName, degreeName, importSkillTags }
}

export function parseCompanyFilterList(raw) {
  if (!raw) return []
  const parts = Array.isArray(raw)
    ? raw.flatMap(item => String(item ?? '').split(COMPANY_SPLIT_RE))
    : String(raw).split(COMPANY_SPLIT_RE)
  const seen = new Set()
  const needles = []
  for (const part of parts) {
    const token = part.trim()
    if (!token) continue
    const key = token.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    needles.push(token)
  }
  return needles
}

export function adaptScraperRecords(records, metadata = {}, options = {}) {
  if (!Array.isArray(records) || records.length > 200000) throw new Error('scraper 导入需要不超过 200,000 行的岗位数组')
  const counts = {
    invalidId: 0, conflictingId: 0, missingJd: 0, missingCompanyId: 0, missingBossId: 0,
    domUntrusted: 0, filteredOutByCompany: 0
  }
  const sourceCapturedAt = scraperCapturedAt(metadata.scraped_at)
  const metadataCompanyFilter = parseCompanyFilterList(metadata.company_filter)
  const explicitCompanyFilter = parseCompanyFilterList(options.companyFilter)
  const effectiveCompanyFilter = explicitCompanyFilter.length
    ? explicitCompanyFilter.join(',')
    : metadataCompanyFilter.length
      ? metadataCompanyFilter.join(',')
      : null
  const handled = new Set([
    'encrypt_job_id', 'encrypt_brand_id', 'encrypt_boss_id', 'title', 'salary', 'salary_source', 'location',
    'jd', 'job_link', 'link', 'boss_name', 'company', 'boss_title', 'boss_active_status',
    'company_scale', 'company_stage', 'company_industry', 'scraped_at',
    'tags', 'tags_list', 'skills', 'skill_tags', 'job_labels', 'welfare'
  ])
  const ignoredHeaders = new Set()
  const rows = []
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('scraper 岗位行必须是对象')
    for (const field of Object.keys(record)) if (!handled.has(field)) ignoredHeaders.add(field)
    const companyName = text(record.boss_name) || text(record.company)
    if (explicitCompanyFilter.length) {
      const folded = (companyName || '').toLowerCase()
      if (!explicitCompanyFilter.some(needle => folded.includes(needle.toLowerCase()))) {
        counts.filteredOutByCompany++
        continue
      }
    }
    const direct = stableId(record.encrypt_job_id), linked = linkedId(record.job_link || record.link)
    const conflicting = Boolean(direct && linked && direct !== linked)
    const encryptJobId = conflicting ? null : direct || linked
    if (conflicting) counts.conflictingId++
    else if (!encryptJobId) counts.invalidId++
    const description = text(record.jd)
    const companyId = stableId(record.encrypt_brand_id), bossId = stableId(record.encrypt_boss_id)
    const [companyScaleLow, companyScaleHigh] = parseCompanySize(record.company_scale)
    const { experienceName, degreeName, importSkillTags } = parseTagFields(record)
    const bossActiveStatus = text(record.boss_active_status)
    const importWelfare = splitTagValues(record.welfare).join(' | ') || null
    const importSalarySource = text(record.salary_source)
    if (importSalarySource === 'dom_untrusted') counts.domUntrusted++
    if (!description) counts.missingJd++
    if (!companyId) counts.missingCompanyId++
    if (!bossId) counts.missingBossId++
    rows.push({
      encryptJobId, jobName: text(record.title), salaryDesc: text(record.salary),
      address: text(record.location), description,
      experienceName, degreeName,
      // boss_name in this format is brandName, never the recruiter's name.
      companyName,
      encryptCompanyId: companyId, encryptBossId: bossId, bossTitle: text(record.boss_title),
      bossActiveStatus,
      companyStageName: text(record.company_stage), companyIndustryName: text(record.company_industry),
      companyScaleLow, companyScaleHigh,
      sourceCapturedAt: scraperCapturedAt(record.scraped_at) || sourceCapturedAt,
      importSkillTags,
      importWelfare,
      importCompanyFilter: effectiveCompanyFilter,
      importSalarySource
    })
  }
  const warnings = [
    'scraper 的 boss_name 按公司品牌导入；MD5 job_id、is_new 和安全参数不会导入，招聘者姓名保持缺失。',
    '源采集时间按原文保存；无时区的时间不推断时区，也不当作岗位发布时间或本库首次入库时间。'
  ]
  if (counts.filteredOutByCompany) warnings.push(`按公司过滤（${explicitCompanyFilter.join('、')}）筛除 ${counts.filteredOutByCompany} 行，保留 ${rows.length} 行。`)
  else if (metadataCompanyFilter.length) warnings.push(`源文件带有公司过滤范围：${metadataCompanyFilter.join('、')}。`)
  if (counts.domUntrusted) warnings.push(`${counts.domUntrusted} 行的薪资来自 DOM 降级抓取（dom_untrusted），可能受字体反爬影响。`)
  if (counts.invalidId) warnings.push(`${counts.invalidId} 行缺少稳定岗位 ID 和有效 BOSS 岗位链接，将跳过。`)
  if (counts.conflictingId) warnings.push(`${counts.conflictingId} 行岗位 ID 与链接冲突，将跳过。`)
  if (counts.missingJd) warnings.push(`${counts.missingJd} 行没有 JD，不会编造 JD 或清空库内已有描述。`)
  if (counts.missingCompanyId || counts.missingBossId)
    warnings.push(`公司 ID 缺失 ${counts.missingCompanyId} 行，招聘者 ID 缺失 ${counts.missingBossId} 行；不按名称制造 ID。`)
  if (metadata.scraped_at && !sourceCapturedAt) warnings.push('文件的源采集时间无效，未推断为当前时间。')
  return { rows, warnings, ignoredHeaders: [...ignoredHeaders].sort(), companyFilter: effectiveCompanyFilter }
}
