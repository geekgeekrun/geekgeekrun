/**
 * Mock 页面的职位数据源。
 *
 * 默认直接只读查询本程序的运行时职位库；库不存在或没有可用记录时，
 * 回退到 `data/jobs.json`（随仓库提交的脱敏初始数据）。E2E 用
 * `MOCK_JOBS_SOURCE=json` 强制走内置数据，保证空运行时目录也能跑。
 *
 * 每次请求命中缓存就复用，过期（默认 5s）后重新读取。
 *
 * 用 sqlite3 CLI 而不是 better-sqlite3：mock 的 dev server 和 daemon /
 * Electron 用的是不同 Node ABI，直接 require 原生模块会踩 ABI 不匹配。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BUNDLED_JOBS_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'jobs.json'
)

const DEFAULT_JOB_COUNT = 300
const DEFAULT_CACHE_MS = 5000

let cache = null

export function resolveRuntimeHome() {
  return process.env.GEEKGEEKRUN_HOME?.trim() || path.join(os.homedir(), '.geekgeekrun')
}

export function resolveDbPath() {
  return (
    process.env.MOCK_JOBS_DB?.trim() ||
    path.join(resolveRuntimeHome(), 'storage', 'public.db')
  )
}

function parseJson(value) {
  if (typeof value !== 'string' || !value) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** 从详细地址里取出区县，列表卡片要显示「北京·昌平区」 */
function pickDistrict(address, cityName) {
  if (typeof address !== 'string') return ''
  const matched = address.match(/([一-龥]{2,8}(?:区|县|市))/)
  if (!matched) return ''
  let district = matched[1]
  if (cityName && district.startsWith(cityName)) {
    district = district.slice(cityName.length)
  }
  return district === cityName ? '' : district
}

/** 职位描述里可能夹带官网、邮箱、手机号，mock 数据统一抹掉 */
function redactContactInfo(text) {
  if (typeof text !== 'string') return text
  return text
    .replace(/https?:\/\/[^\s"'<>]+/g, '[链接已隐藏]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[邮箱已隐藏]')
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[手机号已隐藏]')
}

/** 只在 mock 里存在的地址 id，避免把真实 encryptAddressId 带出去 */
function createMockAddressId(index) {
  return `mock-address-${String(index).padStart(4, '0')}`
}

/** 地图 URL、经纬度会精确定位到公司，页面用不到，直接不返回 */
const DROP_JOB_FIELDS = [
  'staticMapUrl',
  'pcStaticMapUrl',
  'baiduStaticMapUrl',
  'baiduPcStaticMapUrl',
  'longitude',
  'latitude'
]

export function runQuery(dbPath, sql) {
  let raw
  try {
    raw = execFileSync(
      'sqlite3',
      ['-readonly', '-json', `file:${dbPath}?mode=ro`, sql],
      { maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' }
    )
  } catch (err) {
    throw new Error(
      `读取职位库失败（需要本机有 sqlite3 CLI）：${
        err instanceof Error ? err.message : err
      }`
    )
  }
  return raw.trim() ? JSON.parse(raw) : []
}

function sqlStringList(values) {
  return values.map((value) => `'${String(value).replace(/'/g, "''")}'`).join(',')
}

/**
 * 不要按每个职位写关联子查询：900 条职位 × 两张变更表会跑几分钟。
 * 先取最新职位，再按 id 批量取对应的招聘者/公司快照，只做几次全表扫描。
 */
function readRows(dbPath, jobCount) {
  const jobRows = runQuery(
    dbPath,
    `SELECT dataAsJson AS jobJson FROM job_info_change_log ORDER BY updateTime DESC LIMIT ${jobCount * 3}`
  )
  const jobs = jobRows
    .map((row) => parseJson(row.jobJson))
    .filter((job) => job?.encryptId)
  return readRowsForJobs(dbPath, jobs)
}

function normalizeActiveStatus(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** 给一批已解析的职位补齐招聘者/公司/活跃度快照，供生成脚本复用。 */
export function readRowsForJobs(dbPath, jobs) {
  if (!jobs.length) return []

  const jobIds = [...new Set(jobs.map((job) => job.encryptId))]
  const companyRows = runQuery(
    dbPath,
    `SELECT encryptJobId, encryptCompanyId FROM job_info WHERE encryptJobId IN (${sqlStringList(jobIds)})`
  )
  const companyIdByJobId = new Map(
    companyRows.map((row) => [row.encryptJobId, row.encryptCompanyId])
  )

  const bossIds = [...new Set(jobs.map((job) => job.encryptUserId).filter(Boolean))]
  const bossRows = bossIds.length
    ? runQuery(
        dbPath,
        `SELECT encryptBossId, dataAsJson FROM boss_info_change_log ` +
          `WHERE encryptBossId IN (${sqlStringList(bossIds)}) ORDER BY updateTime DESC, rowid DESC`
      )
    : []
  const bossJsonById = new Map()
  for (const row of bossRows) {
    if (!bossJsonById.has(row.encryptBossId)) {
      bossJsonById.set(row.encryptBossId, row.dataAsJson)
    }
  }

  // 活跃度以 boss_active_status_record 的最新记录为准；没有记录或值为空时
  // 返回 null，交给脚本按「未知活跃度」处理（不拿 boss 快照里的旧文案兜底）。
  const activeRows = bossIds.length
    ? runQuery(
        dbPath,
        `SELECT encryptBossId, lastActiveStatus FROM boss_active_status_record ` +
          `WHERE encryptBossId IN (${sqlStringList(bossIds)}) ORDER BY updateTime DESC, rowid DESC`
      )
    : []
  const activeStatusByBossId = new Map()
  for (const row of activeRows) {
    if (!activeStatusByBossId.has(row.encryptBossId)) {
      activeStatusByBossId.set(row.encryptBossId, normalizeActiveStatus(row.lastActiveStatus))
    }
  }

  const companyIds = [...new Set([...companyIdByJobId.values()].filter(Boolean))]
  const companyLogRows = companyIds.length
    ? runQuery(
        dbPath,
        `SELECT encryptCompanyId, dataAsJson FROM company_info_change_log ` +
          `WHERE encryptCompanyId IN (${sqlStringList(companyIds)}) ORDER BY updateTime DESC, rowid DESC`
      )
    : []
  const companyJsonById = new Map()
  for (const row of companyLogRows) {
    if (!companyJsonById.has(row.encryptCompanyId)) {
      companyJsonById.set(row.encryptCompanyId, row.dataAsJson)
    }
  }

  return jobs.map((job) => ({
    jobJson: JSON.stringify(job),
    bossJson: bossJsonById.get(job.encryptUserId) ?? null,
    companyJson: companyJsonById.get(companyIdByJobId.get(job.encryptId)) ?? null,
    activeStatus: activeStatusByBossId.get(job.encryptUserId) ?? null
  }))
}

export function buildJobs(rows, jobCount) {
  const seenJobIds = new Set()
  const bossIdMap = new Map()
  const brandIdMap = new Map()
  let bossSeq = 0
  let brandSeq = 0
  const jobs = []

  for (const row of rows) {
    if (jobs.length >= jobCount) break

    const job = parseJson(row.jobJson)
    const boss = parseJson(row.bossJson)
    const company = parseJson(row.companyJson)

    if (!job?.encryptId || seenJobIds.has(job.encryptId)) continue
    if (!job.jobName || !job.positionName || !job.salaryDesc || !job.postDescription) continue
    if (!boss?.name || !company?.brandName) continue

    seenJobIds.add(job.encryptId)

    if (!bossIdMap.has(job.encryptUserId)) {
      bossSeq += 1
      bossIdMap.set(job.encryptUserId, `mock-boss-${String(bossSeq).padStart(4, '0')}`)
    }
    if (!brandIdMap.has(company.encryptBrandId)) {
      brandSeq += 1
      brandIdMap.set(company.encryptBrandId, `mock-brand-${String(brandSeq).padStart(4, '0')}`)
    }

    const encryptJobId = `mock-job-${String(jobs.length + 1).padStart(4, '0')}`
    const encryptUserId = bossIdMap.get(job.encryptUserId)
    const encryptBrandId = brandIdMap.get(company.encryptBrandId)
    const skills = Array.isArray(job.showSkills)
      ? job.showSkills.filter((it) => typeof it === 'string').slice(0, 6)
      : []

    const listItem = {
      encryptJobId,
      encryptBossId: encryptUserId,
      encryptBrandId,
      jobName: job.jobName,
      positionName: job.positionName,
      salaryDesc: job.salaryDesc,
      cityName: job.locationName ?? '',
      jobExperience: job.experienceName ?? '',
      degreeName: job.degreeName ?? '',
      brandName: company.brandName,
      brandStageName: company.stageName ?? '',
      brandIndustry: company.industryName ?? '',
      brandScaleName: company.scaleName ?? '',
      areaDistrict: job.locationName ?? '',
      businessDistrict: pickDistrict(job.address, job.locationName),
      skills
    }

    const jobInfoForMock = {
      ...job,
      encryptId: encryptJobId,
      encryptUserId,
      encryptAddressId: createMockAddressId(jobs.length + 1),
      invalidStatus: false,
      postDescription: redactContactInfo(job.postDescription),
      showSkills: skills
    }
    for (const key of DROP_JOB_FIELDS) delete jobInfoForMock[key]

    jobs.push({
      listItem,
      detail: {
        jobInfo: jobInfoForMock,
        bossInfo: {
          name: '招聘者',
          title: boss.title || '招聘负责人',
          activeTimeDesc: row.activeStatus ?? null,
          brandName: company.brandName,
          bossOnline: false,
          certificated: true,
          tiny: '',
          large: ''
        },
        brandComInfo: {
          encryptBrandId,
          brandName: company.brandName,
          customerBrandName: company.customerBrandName || company.brandName,
          stage: company.stage ?? null,
          stageName: company.stageName ?? '',
          scale: company.scale ?? null,
          scaleName: company.scaleName ?? '',
          industry: company.industry ?? null,
          industryName: company.industryName ?? '',
          labels: [],
          // 公司介绍常带官网/招聘联系方式，mock 不需要
          introduce: '',
          logo: ''
        }
      }
    })
  }

  return jobs
}

function buildDataset(jobs, { source, dbPath = null } = {}) {
  return {
    jobs,
    dbPath,
    source,
    total: jobs.length,
    loadedAt: new Date().toISOString()
  }
}

function readBundledJobs() {
  const parsed = JSON.parse(fs.readFileSync(BUNDLED_JOBS_PATH, 'utf8'))
  const jobs = Array.isArray(parsed?.jobs) ? parsed.jobs : []
  if (!jobs.length) {
    throw new Error(`内置 mock 职位数据为空：${BUNDLED_JOBS_PATH}`)
  }
  return jobs
}

function resolveJobSource() {
  const raw = (process.env.MOCK_JOBS_SOURCE || 'auto').trim().toLowerCase()
  if (raw === 'auto' || raw === 'db' || raw === 'json') return raw
  throw new Error(`MOCK_JOBS_SOURCE 只能是 auto / db / json，收到：${raw}`)
}

function cacheAndReturn(data) {
  cache = { at: Date.now(), data }
  return data
}

/**
 * 读取 mock 职位数据。
 *
 * `MOCK_JOBS_SOURCE=json` 强制用内置数据（E2E 空库场景）；
 * `=db` 只读职位库，读不到直接报错；默认 `auto` 先读库、失败回退 JSON。
 *
 * @returns {{ jobs: object[], dbPath: string|null, source: 'db'|'json', total: number, loadedAt: string }}
 */
export function loadMockJobs() {
  const cacheMs = Math.max(
    0,
    Number(process.env.MOCK_JOBS_CACHE_MS) || DEFAULT_CACHE_MS
  )
  if (cache && Date.now() - cache.at < cacheMs) {
    return cache.data
  }

  const source = resolveJobSource()
  if (source === 'json') {
    return cacheAndReturn(buildDataset(readBundledJobs(), { source: 'json' }))
  }

  const dbPath = resolveDbPath()
  if (!fs.existsSync(dbPath)) {
    if (source === 'db') {
      throw new Error(
        `找不到运行时数据库：${dbPath}。用 GEEKGEEKRUN_HOME 指向运行时目录，或用 MOCK_JOBS_DB 直接指定 .db 文件`
      )
    }
    console.warn(`[mock] 运行时数据库不存在（${dbPath}），回退到内置 data/jobs.json`)
    return cacheAndReturn(buildDataset(readBundledJobs(), { source: 'json' }))
  }

  try {
    const jobCount = Math.max(10, Number(process.env.MOCK_JOBS_COUNT) || DEFAULT_JOB_COUNT)
    const jobs = buildJobs(readRows(dbPath, jobCount), jobCount)
    if (jobs.length === 0) {
      throw new Error('职位库里没有可用的完整职位记录（需要职位、招聘者、公司三份数据齐全）')
    }
    return cacheAndReturn(buildDataset(jobs, { source: 'db', dbPath }))
  } catch (err) {
    if (source === 'db') throw err
    const reason = err instanceof Error ? err.message : String(err)
    console.warn(`[mock] 读取职位库失败，回退到内置 data/jobs.json：${reason}`)
    const data = buildDataset(readBundledJobs(), { source: 'json' })
    data.fallbackReason = reason
    return cacheAndReturn(data)
  }
}
