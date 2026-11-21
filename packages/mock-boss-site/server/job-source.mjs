/**
 * Mock 页面的职位数据源。
 *
 * 读取顺序（开发态与正式包一致）：
 * 1. 守护进程的 `/api/preview/job-snapshots` 只读快照——不依赖 sqlite3 CLI，
 *    Windows 上也能拿到职位库；
 * 2. sqlite3 CLI 直接读 `public.db`（有 CLI 的环境，daemon 未启动时用）；
 * 3. 随包的 `data/jobs.json`（空库 / 完全读不到时的兜底）。
 *
 * `MOCK_JOBS_SOURCE=json` 强制走内置数据（E2E 空运行时目录），`=db` 只读库、
 * 读不到直接报错。`MOCK_JOBS_MIN_COUNT`（默认 1）可调高“库里有几条才算可用”。
 *
 * 用 sqlite3 CLI 而不是 better-sqlite3：mock 的 dev server 和 daemon /
 * Electron 用的是不同 Node ABI，直接 require 原生模块会踩 ABI 不匹配。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDaemonEndpointFromRuntime } from '../../geek-auto-start-chat-with-boss/ai-filter-verification-cache.mjs'

const BUNDLED_JOBS_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'jobs.json'
)

const DEFAULT_JOB_COUNT = 300
const DEFAULT_MIN_JOBS = 1
const DEFAULT_CACHE_MS = 5000

let cache = null
/** 守护进程快照的最新结果；开发态与正式包共用同一份读取逻辑 */
let daemonDataset = null
let daemonRefresh = null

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

/** 只在 mock 里存在的地址 id，避免把真实 encryptAddressId 带出去 */
function createMockAddressId(index) {
  return `mock-address-${String(index).padStart(4, '0')}`
}

/** 地图图片 URL 页面用不到，直接不返回；经纬度保留 */
const DROP_JOB_FIELDS = [
  'staticMapUrl',
  'pcStaticMapUrl',
  'baiduStaticMapUrl',
  'baiduPcStaticMapUrl'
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
      postDescription: job.postDescription,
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

export function buildDataset(jobs, { source, dbPath = null } = {}) {
  return {
    jobs,
    dbPath,
    source,
    total: jobs.length,
    loadedAt: new Date().toISOString()
  }
}

export function readBundledJobs() {
  const jobsPath = process.env.MOCK_JOBS_JSON_PATH?.trim() || BUNDLED_JOBS_PATH
  const parsed = JSON.parse(fs.readFileSync(jobsPath, 'utf8'))
  const jobs = Array.isArray(parsed?.jobs) ? parsed.jobs : []
  if (!jobs.length) {
    throw new Error(`内置 mock 职位数据为空：${jobsPath}`)
  }
  return jobs
}

/**
 * 从守护进程取一次职位库快照；没启动 / 没数据 / 超时都返回 null。
 * 开发态与正式包都走这里，保证两种形态看到同一份数据。
 */
export async function fetchDaemonDataset({
  jobCount = DEFAULT_JOB_COUNT,
  runtimeHome = resolveRuntimeHome()
} = {}) {
  const endpoint = readDaemonEndpointFromRuntime(runtimeHome)
  if (!endpoint) return null
  try {
    const response = await fetch(
      `${endpoint.endpoint}/api/preview/job-snapshots?limit=${jobCount}`,
      {
        headers: { authorization: `Bearer ${endpoint.token}` },
        signal: AbortSignal.timeout(3000)
      }
    )
    if (!response.ok) return null
    const data = await response.json()
    const rows = Array.isArray(data?.rows) ? data.rows : []
    if (!rows.length) return null
    const jobs = buildJobs(rows, jobCount)
    return jobs.length ? buildDataset(jobs, { source: 'daemon' }) : null
  } catch {
    return null
  }
}

/**
 * 后台定时刷新守护进程快照。返回的 `ready` 在首次尝试结束后 resolve
 * （成功或失败都算），调用方可以据此让首个页面请求等数据就绪。
 */
export function startDaemonJobRefresh({
  intervalMs = DEFAULT_CACHE_MS,
  jobCount = DEFAULT_JOB_COUNT,
  onUpdate
} = {}) {
  if (daemonRefresh) return daemonRefresh
  let updating = false
  const run = async () => {
    if (updating) return
    updating = true
    try {
      const data = await fetchDaemonDataset({ jobCount })
      if (data) {
        daemonDataset = data
        onUpdate?.(data)
      }
    } finally {
      updating = false
    }
  }
  const ready = run()
  const timer = setInterval(run, Math.max(1000, intervalMs))
  timer.unref?.()
  daemonRefresh = { ready, run, timer }
  return daemonRefresh
}

function ensureDaemonRefresh() {
  if (daemonRefresh) return
  startDaemonJobRefresh({
    intervalMs: Number(process.env.MOCK_JOBS_REFRESH_MS) || DEFAULT_CACHE_MS,
    jobCount: Math.max(10, Number(process.env.MOCK_JOBS_COUNT) || DEFAULT_JOB_COUNT)
  })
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

  const source = resolveJobSource()
  if (source === 'json') {
    return cacheAndReturn(buildDataset(readBundledJobs(), { source: 'json' }))
  }

  // 先看守护进程快照：它和正式包看到的是同一份职位库，不依赖 sqlite3 CLI
  ensureDaemonRefresh()
  if (daemonDataset) {
    return cacheAndReturn(daemonDataset)
  }

  if (cache && Date.now() - cache.at < cacheMs) {
    return cache.data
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
    const minJobs = Math.max(1, Number(process.env.MOCK_JOBS_MIN_COUNT) || DEFAULT_MIN_JOBS)
    const jobs = buildJobs(readRows(dbPath, jobCount), jobCount)
    if (jobs.length < minJobs) {
      throw new Error(
        `职位库里可用职位不足：需要至少 ${minJobs} 条，只有 ${jobs.length} 条` +
          '（可调小 MOCK_JOBS_MIN_COUNT，或用 MOCK_JOBS_SOURCE=json）'
      )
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
