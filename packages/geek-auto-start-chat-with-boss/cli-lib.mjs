import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomicSync } from '@geekgeekrun/utils/atomic-json.mjs'
import { parseSalaryDetails, parseCompanySize, explicitJobNature } from '@geekgeekrun/utils/job-values.cjs'
import { adaptScraperRecords, parseCompanyFilterList, scraperCapturedAt } from '../ui/src/common/scraper-import.mjs'
import { formatCompanyScaleBucket } from '../ui/src/common/job-summary-engine.mjs'
import { resolveCitySync, resolveFilterCode } from './city-resolver.mjs'
import { normalizePositionCodes } from './search-source.mjs'
import { companySelections, validateJobFilterConfig } from './job-filter-config.mjs'
import { DEFAULT_RUN_BUDGET, normalizeRunBudget } from './run-settings.mjs'
import { jobComparisonScope } from './job-comparison-scope.mjs'

export const SCRAPER_LIST_CSV_COLUMNS = [
  'encrypt_job_id', 'title', 'salary', 'salary_source', 'location', 'tags',
  'boss_name', 'boss_title', 'boss_active_status',
  'company_scale', 'company_stage', 'company_industry',
  'skills', 'job_link', 'welfare'
]

export const SCRAPER_DETAIL_CSV_COLUMNS = [
  'encrypt_job_id', 'title', 'company', 'salary', 'salary_source', 'location',
  'boss_active_status', 'tags_list', 'job_link', 'skill_tags', 'jd'
]

export const NATIVE_JOB_CSV_COLUMNS = [
  'encryptJobId', 'companyName', 'jobName', 'positionName', 'experienceName',
  'degreeName', 'jobNatureName', 'salaryDesc', 'salaryUnit', 'salaryLow', 'salaryHigh',
  'salaryMonth', 'address', 'bossName', 'bossTitle', 'bossActiveStatus',
  'companyStageName', 'companyIndustryName', 'firstSeenAt', 'discoveryOrigin',
  'importSource', 'sourceCapturedAt', 'description'
]

/** RFC 4180 CSV parser preserving BOM removal, leading zeros, and multiline quoted values. */
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && !field) {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  while (rows.length && rows[rows.length - 1].every(cell => cell === '')) rows.pop()
  if (!rows.length) return []
  const headers = rows[0].map(h => h.trim())
  return rows.slice(1).map(cells => {
    const obj = {}
    for (let i = 0; i < headers.length; i++) {
      if (!headers[i]) continue
      obj[headers[i]] = cells[i] ?? ''
    }
    return obj
  })
}

function escapeCsvCell(value) {
  const str = value == null ? '' : (Array.isArray(value) ? value.join(' | ') : String(value))
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}

export function formatCsv(columns, rows, { bom = true } = {}) {
  const lines = [columns.map(escapeCsvCell).join(',')]
  for (const row of rows) {
    lines.push(columns.map(col => escapeCsvCell(row?.[col])).join(','))
  }
  return (bom ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n'
}

function looksLikeScraperRecords(records, metadata) {
  if (metadata && Array.isArray(metadata.jobs)) return true
  const sample = records.find(r => r && typeof r === 'object')
  if (!sample) return false
  const keys = Object.keys(sample)
  return keys.some(k => [
    'encrypt_job_id', 'job_id', 'job_link', 'boss_name', 'salary_source',
    'boss_active_status', 'skill_tags', 'jd', 'company_scale'
  ].includes(k))
}

function normalizeNativeJobRecord(record) {
  const get = (...keys) => {
    for (const k of keys) {
      if (record[k] !== undefined && record[k] !== null && String(record[k]).trim() !== '') return record[k]
    }
    return null
  }
  const str = (...keys) => {
    const v = get(...keys)
    return v == null ? null : String(v).trim()
  }
  const num = (...keys) => {
    const v = get(...keys)
    const n = v == null ? NaN : Number(v)
    return Number.isFinite(n) ? n : null
  }
  const [scaleLow, scaleHigh] = parseCompanySize(str('companyScale', '公司规模'))
  return {
    encryptJobId: str('encryptJobId', '职位ID'),
    jobName: str('jobName', '职位名称'),
    positionName: str('positionName', '职位分类'),
    experienceName: str('experienceName', '工作经验'),
    degreeName: str('degreeName', '学历'),
    jobNatureName: str('jobNatureName', '求职类型'),
    salaryDesc: str('salaryDesc', '原始薪资'),
    salaryLow: num('salaryLow', '最低月薪(k)'),
    salaryHigh: num('salaryHigh', '最高月薪(k)'),
    salaryMonth: num('salaryMonth', '薪数'),
    address: str('address', '工作地址'),
    description: str('description', '职位描述'),
    companyName: str('companyName', '公司'),
    encryptCompanyId: str('encryptCompanyId', '公司ID'),
    encryptBossId: str('encryptBossId', 'BOSS ID'),
    bossName: str('bossName', 'BOSS'),
    bossTitle: str('bossTitle', 'BOSS身份'),
    bossActiveStatus: str('bossActiveStatus', '招聘者活跃'),
    companyStageName: str('companyStageName', '融资情况'),
    companyIndustryName: str('companyIndustryName', '所在行业'),
    companyScaleLow: num('companyScaleLow') ?? scaleLow,
    companyScaleHigh: num('companyScaleHigh') ?? scaleHigh,
    importSkillTags: str('importSkillTags', '导入技能标签'),
    importWelfare: str('importWelfare', '导入福利标签'),
    firstSeenAt: str('firstSeenAt', '首次入库时间'),
    discoveryOrigin: str('discoveryOrigin', '入库来源')
  }
}

export function loadJobFileRecords(filePath, { format = 'auto', companyFilter = '' } = {}) {
  const resolved = path.resolve(filePath)
  const rawText = fs.readFileSync(resolved, 'utf8')
  let records = []
  let metadata = {}
  if (/\.csv$/i.test(resolved)) {
    records = parseCsv(rawText)
  } else {
    const parsed = JSON.parse(rawText)
    if (Array.isArray(parsed)) {
      records = parsed
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.jobs)) {
      records = parsed.jobs
      metadata = parsed
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.rows)) {
      records = parsed.rows
      metadata = parsed
    } else {
      throw new Error(`无法识别的文件结构: ${resolved}`)
    }
  }

  const effectiveFormat = format === 'auto'
    ? (looksLikeScraperRecords(records, metadata) ? 'boss-zhipin-scraper' : 'native')
    : format
  if (!['boss-zhipin-scraper', 'native'].includes(effectiveFormat)) {
    throw new Error(`不支持的格式: ${format}`)
  }

  if (effectiveFormat === 'boss-zhipin-scraper') {
    const adapted = adaptScraperRecords(records, metadata, { companyFilter })
    return {
      format: 'boss-zhipin-scraper',
      filePath: resolved,
      fileName: path.basename(resolved),
      rows: adapted.rows,
      warnings: adapted.warnings,
      ignoredHeaders: adapted.ignoredHeaders,
      metadata: {
        keyword: typeof metadata.keyword === 'string' ? metadata.keyword : '',
        city: typeof metadata.city === 'string' ? metadata.city : '',
        companyFilter: adapted.companyFilter || '',
        scrapedAt: metadata.scraped_at || null
      }
    }
  }

  const needles = parseCompanyFilterList(companyFilter)
  let rows = records.filter(r => r && typeof r === 'object').map(normalizeNativeJobRecord)
  const warnings = []
  if (needles.length) {
    const before = rows.length
    rows = rows.filter(r => {
      const name = String(r.companyName || '').toLowerCase()
      return needles.some(needle => name.includes(needle.toLowerCase()))
    })
    warnings.push(`按公司过滤（${needles.join('、')}）：${before} → ${rows.length} 条`)
  }
  return {
    format: 'native',
    filePath: resolved,
    fileName: path.basename(resolved),
    rows,
    warnings,
    ignoredHeaders: [],
    metadata: { keyword: '', city: '', companyFilter: needles.join(','), scrapedAt: null }
  }
}

/** Merge detail rows into list rows by encryptJobId. If listRows is empty, returns [] (no out-of-scope JD leakage). */
export function mergeListAndDetailRows(listRows, detailRows) {
  if (!Array.isArray(listRows) || !listRows.length) return []
  const byId = new Map()
  for (const detail of detailRows || []) {
    if (detail?.encryptJobId) byId.set(detail.encryptJobId, detail)
  }
  return listRows.map(row => {
    const detail = row?.encryptJobId ? byId.get(row.encryptJobId) : null
    if (!detail) return row
    const mergedTags = [row.importSkillTags, detail.importSkillTags]
      .filter(Boolean)
      .flatMap(s => String(s).split('|').map(t => t.trim()).filter(Boolean))
    const uniqueTags = [...new Map(mergedTags.map(t => [t.toLowerCase(), t])).values()].join(' | ') || null
    return {
      ...row,
      description: detail.description || row.description || null,
      bossActiveStatus: detail.bossActiveStatus || row.bossActiveStatus || null,
      experienceName: row.experienceName || detail.experienceName || null,
      degreeName: row.degreeName || detail.degreeName || null,
      importSkillTags: uniqueTags
    }
  })
}

export function toScraperJobRecord(row) {
  const tags = [row.experienceName, row.degreeName].filter(Boolean).join(' | ')
  const encryptJobId = row.encryptJobId || ''
  return {
    encrypt_job_id: encryptJobId,
    encrypt_brand_id: row.encryptCompanyId || '',
    encrypt_boss_id: row.encryptBossId || '',
    title: row.jobName || '',
    salary: row.salaryDesc || (row.salaryLow != null && row.salaryHigh != null ? `${row.salaryLow}-${row.salaryHigh}K` : ''),
    salary_source: row.importSalarySource || 'api',
    location: row.address || '',
    tags,
    tags_list: tags,
    boss_name: row.companyName || '',
    company: row.companyName || '',
    boss_title: row.bossTitle || '',
    boss_active_status: row.bossActiveStatus || '',
    company_scale: formatCompanyScaleBucket(row.companyScaleLow, row.companyScaleHigh),
    company_stage: row.companyStageName || '',
    company_industry: row.companyIndustryName || '',
    skills: row.importSkillTags || '',
    skill_tags: row.importSkillTags ? String(row.importSkillTags).split('|').map(t => t.trim()).filter(Boolean) : [],
    job_link: encryptJobId ? `https://www.zhipin.com/job_detail/${encryptJobId}.html` : '',
    company_link: row.encryptCompanyId ? `https://www.zhipin.com/gongsi/${row.encryptCompanyId}.html` : '',
    welfare: row.importWelfare || '',
    jd: row.description || ''
  }
}

const escapeLike = s => `%${String(s ?? '').replace(/[\\%_]/g, m => `\\${m}`)}%`

export function queryDbJobs(db, {
  dataset = 'jobLibrary',
  keyword = '',
  city = '',
  company = '',
  runId = null,
  onlyNew = false,
  diffBase = null,
  limit = 5000,
  getJobRunComparison = null
} = {}) {
  if (!['jobLibrary', 'favoriteJobs'].includes(dataset)) {
    throw new Error(`不支持的查询数据集: ${dataset}`)
  }
  const jobCols = `
    j.encryptJobId, j.jobName, j.positionName, j.salaryLow, j.salaryHigh, j.salaryMonth,
    j.salaryDesc, j.salaryUnit, j.salaryAmountLow, j.salaryAmountHigh, j.jobNatureName,
    j.experienceName, j.degreeName, j.address, j.description, j.encryptBossId, j.encryptCompanyId,
    c.scaleLow AS companyScaleLow, c.scaleHigh AS companyScaleHigh,
    c.industryName AS companyIndustryName, c.stageName AS companyStageName,
    d.firstSeenAt, d.firstSeenRunId, d.origin AS discoveryOrigin, d.lastSeenAt,
    b.name AS bossName, b.title AS bossTitle,
    COALESCE(NULLIF(a.lastActiveStatus, ''), i.bossActiveStatus) AS bossActiveStatus,
    COALESCE(NULLIF(c.name, ''), i.companyName) AS companyName,
    i.sourceFormat AS importSource, i.sourceCapturedAt, i.importedAt, i.fileName AS importFileName,
    i.companyFilter AS importCompanyFilter, i.skillTags AS importSkillTags,
    i.welfare AS importWelfare, i.salarySource AS importSalarySource`
  const from = dataset === 'favoriteJobs'
    ? `FROM (SELECT DISTINCT ${jobCols}
        FROM favorite_job f
        LEFT JOIN job_info j ON j.encryptJobId = f.encryptJobId
        LEFT JOIN job_import_record i ON i.encryptJobId = f.encryptJobId
        LEFT JOIN job_discovery d ON d.encryptJobId = f.encryptJobId
        LEFT JOIN boss_info b ON b.encryptBossId = j.encryptBossId
        LEFT JOIN (SELECT encryptBossId, lastActiveStatus, MAX(id) AS _id FROM boss_active_status_record GROUP BY encryptBossId) a ON a.encryptBossId = j.encryptBossId
        LEFT JOIN company_info c ON c.encryptCompanyId = j.encryptCompanyId
        WHERE j.encryptJobId IS NOT NULL) AS t`
    : `FROM (SELECT ${jobCols}
        FROM job_info j
        LEFT JOIN job_import_record i ON i.encryptJobId = j.encryptJobId
        LEFT JOIN job_discovery d ON d.encryptJobId = j.encryptJobId
        LEFT JOIN boss_info b ON b.encryptBossId = j.encryptBossId
        LEFT JOIN (SELECT encryptBossId, lastActiveStatus, MAX(id) AS _id FROM boss_active_status_record GROUP BY encryptBossId) a ON a.encryptBossId = j.encryptBossId
        LEFT JOIN company_info c ON c.encryptCompanyId = j.encryptCompanyId) AS t`

  const clauses = []
  const params = []
  if (runId != null) {
    const id = Number(runId)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`无效的任务编号: ${runId}`)
    clauses.push('EXISTS (SELECT 1 FROM job_run_observation o WHERE o.runRecordId = ? AND o.encryptJobId = t.encryptJobId)')
    params.push(id)
    if (onlyNew) {
      clauses.push('t.firstSeenRunId = ?')
      params.push(id)
    }
    if (diffBase != null && diffBase !== false) {
      if (typeof getJobRunComparison !== 'function') throw new Error('缺少同范围对比函数')
      const comparison = getJobRunComparison(db, id, diffBase === true ? undefined : diffBase)
      if (!comparison.baselineRunId) {
        throw new Error(comparison.reason || '没有可用的同范围比较基准')
      }
      clauses.push('NOT EXISTS (SELECT 1 FROM job_run_observation b WHERE b.runRecordId = ? AND b.encryptJobId = t.encryptJobId)')
      params.push(comparison.baselineRunId)
    }
  } else if (diffBase != null && diffBase !== false) {
    throw new Error('指定 --diff-base 时必须同时指定 --run-id')
  }

  for (const token of String(keyword ?? '').trim().split(/\s+/).filter(Boolean)) {
    const like = escapeLike(token)
    clauses.push(`(t.jobName LIKE ? ESCAPE '\\' OR t.positionName LIKE ? ESCAPE '\\' OR t.companyName LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.importSkillTags LIKE ? ESCAPE '\\')`)
    params.push(like, like, like, like, like)
  }

  if (String(city ?? '').trim()) {
    clauses.push(`t.address LIKE ? ESCAPE '\\'`)
    params.push(escapeLike(String(city).trim()))
  }

  const companies = parseCompanyFilterList(company)
  if (companies.length) {
    clauses.push(`(${companies.map(() => `LOWER(t.companyName) LIKE ? ESCAPE '\\'`).join(' OR ')})`)
    for (const c of companies) params.push(escapeLike(c.toLowerCase()))
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const totalRow = db.prepare(`SELECT COUNT(DISTINCT t.encryptJobId) AS total ${from} ${where}`).get(...params)
  const total = Number(totalRow?.total ?? 0)
  const cap = Math.min(200000, Math.max(1, Number(limit) || 5000))
  const rows = db.prepare(
    `SELECT t.*, length(t.description) > 50000 AS textTruncated ${from} ${where}
     GROUP BY t.encryptJobId ORDER BY t.firstSeenAt DESC, t.encryptJobId LIMIT ?`
  ).all(...params, cap)
  return { total, rows }
}

const isBlank = v => v === null || v === undefined || v === ''
const cleanStr = v => (isBlank(v) || !String(v).trim() ? null : String(v))
const cleanKey = v => cleanStr(v)?.trim() ?? null
const cleanNum = v => {
  if (isBlank(v)) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const nowDbDate = () => new Date().toISOString().replace('T', ' ').replace('Z', '')

function sameVal(a, b) {
  if (a === b) return true
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b)
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b)
  return String(a).replace(/\r\n/g, '\n') === String(b).replace(/\r\n/g, '\n')
}

function upsertRow(db, table, pk, values, required = {}, { insertOnly = false } = {}) {
  const present = Object.entries(values).filter(([k, v]) => k !== pk && !isBlank(v))
  const existing = db.prepare(`SELECT * FROM "${table}" WHERE "${pk}" = ?`).get(values[pk])
  if (existing) {
    const changed = insertOnly ? [] : present.filter(([k, v]) => !sameVal(existing[k], v))
    if (!changed.length) return 'unchanged'
    db.prepare(`UPDATE "${table}" SET ${changed.map(([k]) => `"${k}" = ?`).join(', ')} WHERE "${pk}" = ?`)
      .run(...changed.map(([, v]) => v), values[pk])
    return 'updated'
  }
  const insertValues = { ...required, ...Object.fromEntries(present), [pk]: values[pk] }
  const keys = Object.keys(insertValues)
  db.prepare(`INSERT INTO "${table}" (${keys.map(k => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
    .run(...keys.map(k => insertValues[k]))
  return 'inserted'
}

/** Savepoint-isolated import matching run-data.ts semantics (zero messaging or browser side effects). */
export function importJobsIntoDb(db, rows, {
  sourceFormat = 'boss-zhipin-scraper',
  sourceFileName = '',
  ensureJobDiscovery
} = {}) {
  if (typeof ensureJobDiscovery !== 'function') throw new Error('缺少 ensureJobDiscovery 函数')
  const res = { total: rows.length, inserted: 0, updated: 0, skipped: 0, errors: [] }
  const importOne = db.transaction(row => {
    const id = cleanKey(row?.encryptJobId)
    if (!id) throw new Error('缺少职位ID')
    if (!isBlank(row.encryptCompanyId)) {
      upsertRow(db, 'company_info', 'encryptCompanyId', {
        encryptCompanyId: cleanKey(row.encryptCompanyId),
        name: cleanStr(row.companyName),
        scaleLow: cleanNum(row.companyScaleLow),
        scaleHigh: cleanNum(row.companyScaleHigh),
        stageName: cleanStr(row.companyStageName),
        industryName: cleanStr(row.companyIndustryName)
      }, { name: cleanStr(row.companyName) ?? '', brandName: cleanStr(row.companyName) ?? '' }, { insertOnly: true })
    }
    if (!isBlank(row.encryptBossId)) {
      upsertRow(db, 'boss_info', 'encryptBossId', {
        encryptBossId: cleanKey(row.encryptBossId),
        name: cleanStr(row.bossName),
        title: cleanStr(row.bossTitle),
        encryptCompanyId: cleanKey(row.encryptCompanyId)
      }, { name: '', title: '', date: nowDbDate() }, { insertOnly: true })
    }
    ensureJobDiscovery(db, id, 'import')
    const salary = typeof row.salaryDesc === 'string' && row.salaryDesc.trim() ? parseSalaryDetails(row.salaryDesc) : null
    const legacyLow = cleanNum(row.salaryLow), legacyHigh = cleanNum(row.salaryHigh)
    const result = upsertRow(db, 'job_info', 'encryptJobId', {
      encryptJobId: id,
      jobName: cleanStr(row.jobName),
      positionName: cleanStr(row.positionName),
      ...(salary ? {
        salaryDesc: salary.raw, salaryUnit: salary.unit,
        salaryAmountLow: salary.low, salaryAmountHigh: salary.high,
        salaryLow: salary.unit === 'month' && salary.low != null ? salary.low / 1000 : null,
        salaryHigh: salary.unit === 'month' && salary.high != null ? salary.high / 1000 : null,
        salaryMonth: salary.month
      } : {
        salaryLow: legacyLow, salaryHigh: legacyHigh, salaryMonth: cleanNum(row.salaryMonth),
        salaryDesc: null, salaryUnit: legacyLow != null || legacyHigh != null ? 'month' : null,
        salaryAmountLow: legacyLow == null ? null : legacyLow * 1000,
        salaryAmountHigh: legacyHigh == null ? null : legacyHigh * 1000
      }),
      ...(Object.hasOwn(row, 'jobNatureName') ? { jobNatureName: explicitJobNature(row) } : {}),
      experienceName: cleanStr(row.experienceName),
      degreeName: cleanStr(row.degreeName),
      address: cleanStr(row.address),
      description: cleanStr(row.description),
      encryptBossId: cleanKey(row.encryptBossId),
      encryptCompanyId: cleanKey(row.encryptCompanyId)
    }, {
      jobName: '', positionName: '', experienceName: '', description: '', encryptBossId: '', encryptCompanyId: ''
    })
    if (sourceFormat === 'boss-zhipin-scraper') {
      const activeStatus = cleanStr(row.bossActiveStatus)
      const bossId = cleanKey(row.encryptBossId)
      if (bossId && activeStatus) {
        const latest = db.prepare(
          'SELECT id, lastActiveStatus FROM boss_active_status_record WHERE encryptBossId = ? ORDER BY id DESC LIMIT 1'
        ).get(bossId)
        if (!latest || latest.lastActiveStatus !== activeStatus) {
          db.prepare('INSERT INTO boss_active_status_record (encryptBossId, lastActiveStatus, updateTime) VALUES (?, ?, ?)')
            .run(bossId, activeStatus, nowDbDate())
        }
      }
      db.prepare(`INSERT INTO job_import_record
        (encryptJobId, sourceFormat, sourceCapturedAt, importedAt, fileName, companyName, missingDescription,
         bossActiveStatus, skillTags, welfare, companyFilter, salarySource)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(encryptJobId) DO UPDATE SET
        sourceFormat = excluded.sourceFormat, sourceCapturedAt = excluded.sourceCapturedAt,
        importedAt = excluded.importedAt, fileName = excluded.fileName,
        companyName = COALESCE(NULLIF(excluded.companyName, ''), job_import_record.companyName),
        missingDescription = excluded.missingDescription,
        bossActiveStatus = COALESCE(NULLIF(excluded.bossActiveStatus, ''), job_import_record.bossActiveStatus),
        skillTags = COALESCE(NULLIF(excluded.skillTags, ''), job_import_record.skillTags),
        welfare = COALESCE(NULLIF(excluded.welfare, ''), job_import_record.welfare),
        companyFilter = excluded.companyFilter,
        salarySource = COALESCE(NULLIF(excluded.salarySource, ''), job_import_record.salarySource)`)
        .run(
          id, sourceFormat, scraperCapturedAt(row.sourceCapturedAt), nowDbDate(),
          String(sourceFileName || '').replace(/^.*[\\/]/, '').slice(0, 255),
          cleanStr(row.companyName), cleanStr(row.description) ? 0 : 1,
          activeStatus, cleanStr(row.importSkillTags), cleanStr(row.importWelfare),
          cleanStr(row.importCompanyFilter), cleanStr(row.importSalarySource)
        )
      return result === 'unchanged' ? 'updated' : result
    }
    return result
  })

  db.transaction(() => {
    rows.forEach((row, index) => {
      try {
        const outcome = importOne(row ?? {})
        if (outcome === 'inserted') res.inserted++
        else if (outcome === 'updated') res.updated++
        else res.skipped++
      } catch (err) {
        res.skipped++
        if (res.errors.length < 200) {
          res.errors.push({ row: index + 2, message: err?.message ?? String(err) })
        }
      }
    })
  })()
  return res
}

export function writeExportFile(outputPath, rows, {
  format = 'json',
  dataset = 'jobLibrary',
  keyword = '',
  city = '',
  companyFilter = ''
} = {}) {
  const resolved = path.resolve(outputPath)
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  let content
  if (format === 'json') {
    content = JSON.stringify({ dataset, exportedAt: new Date().toISOString(), total: rows.length, rows }, null, 2)
  } else if (format === 'csv') {
    content = formatCsv(NATIVE_JOB_CSV_COLUMNS, rows, { bom: true })
  } else if (format === 'scraper-json') {
    const jobs = rows.map(toScraperJobRecord)
    content = JSON.stringify({
      keyword,
      city,
      company_filter: companyFilter,
      scraped_at: new Date().toISOString(),
      total: jobs.length,
      jobs
    }, null, 2)
  } else if (format === 'scraper-csv') {
    const jobs = rows.map(toScraperJobRecord)
    const hasJd = jobs.some(j => j.jd)
    content = formatCsv(hasJd ? SCRAPER_DETAIL_CSV_COLUMNS : SCRAPER_LIST_CSV_COLUMNS, jobs, { bom: true })
  } else {
    throw new Error(`不支持的导出格式: ${format}（可选 json / csv / scraper-json / scraper-csv）`)
  }
  writeFileAtomicSync(resolved, content)
  return { filePath: resolved, count: rows.length, format }
}

/** Build a strict collect-only frozen config snapshot from scraper-style CLI flags. */
export function buildCollectConfigFromCli(args = {}, baseConfig = {}) {
  const keyword = String(args.keyword ?? '').trim()
  const rawPositions = args.position != null ? String(args.position).split(/[,，、\s]+/).filter(Boolean) : []
  const positionCodes = normalizePositionCodes(rawPositions)
  if (!keyword && !positionCodes.length) {
    throw new Error('请至少指定 --keyword 或 --position')
  }

  const cityResolved = args.city ? resolveCitySync(args.city) : null
  const companies = companySelections(Array.isArray(args.company) ? args.company.join(',') : args.company)
  const salaryFilter = args.salary ? resolveFilterCode('salary', args.salary) : null
  const expFilter = args.experience ? resolveFilterCode('experience', args.experience) : null
  const degreeFilter = args.degree ? resolveFilterCode('degree', args.degree) : null
  const scaleFilter = args.scale ? resolveFilterCode('scale', args.scale) : null
  const stageFilter = args.stage ? resolveFilterCode('stage', args.stage) : null

  const runBudget = normalizeRunBudget({
    requests: args['max-requests'] ?? DEFAULT_RUN_BUDGET.requests,
    detailRequests: args['max-details'] ?? DEFAULT_RUN_BUDGET.detailRequests,
    activeMinutes: args['max-minutes'] ?? DEFAULT_RUN_BUDGET.activeMinutes
  })

  const boss = {
    ...(baseConfig['boss.json'] || {}),
    autoChatRunMode: 'collect',
    collectOnlyMatchingJobs: !args.all,
    autoChatRunInBackground: true,
    autoChatRunBudget: runBudget,
    fieldsForUseCommonConfig: {},
    jobSourceList: [
      {
        type: 'search',
        enabled: true,
        children: [{ enabled: true, keyword, positionCodes }]
      }
    ],
    expectCityList: cityResolved && cityResolved.name !== '全国' ? [cityResolved.name] : [],
    expectWorkExpList: expFilter ? [Number(expFilter.code)] : [],
    anyCombineRecommendJobFilter: {
      cityList: cityResolved ? [cityResolved.name] : [],
      salaryList: salaryFilter ? [Number(salaryFilter.code)] : [],
      experienceList: expFilter ? [Number(expFilter.code)] : [],
      degreeList: degreeFilter ? [Number(degreeFilter.code)] : [],
      scaleList: scaleFilter ? [Number(scaleFilter.code)] : [],
      industryList: []
    },
    requiredJobConditions: {
      jobNatures: [],
      degrees: degreeFilter ? [degreeFilter.name] : [],
      industries: [],
      financingStages: stageFilter ? [stageFilter.name] : [],
      excludedWords: []
    }
  }
  validateJobFilterConfig(boss)

  const config = {
    'boss.json': boss,
    'common-job-condition-config.json': baseConfig['common-job-condition-config.json'] || {},
    'target-company-list.json': companies
  }
  return {
    config,
    scopeSignature: jobComparisonScope(config),
    summary: {
      mode: 'collect',
      collectOnlyMatchingJobs: boss.collectOnlyMatchingJobs,
      keyword,
      positionCodes,
      city: cityResolved,
      companies,
      filters: {
        salary: salaryFilter,
        experience: expFilter,
        degree: degreeFilter,
        scale: scaleFilter,
        stage: stageFilter
      },
      budget: runBudget
    }
  }
}
