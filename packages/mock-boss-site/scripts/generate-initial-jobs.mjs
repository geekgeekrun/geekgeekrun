#!/usr/bin/env node
/**
 * 从本机职位库随机抽取 50 条职位，脱敏后写入 `data/jobs.json`。
 *
 * 默认 30 条前端开发工程师 + 20 条其他职位，供 E2E / 空库环境使用。
 * 复用 `server/job-source.mjs` 的构建逻辑，因此招聘者姓名统一成「招聘者」，
 * 职位 / 招聘者 / 公司 / 地址 id 全部换成 mock-*；职位描述里的邮箱、手机号、
 * 外链也会被抹掉。
 *
 * 候选集是最近一段变更日志，再用固定 seed 洗牌；同一份职位库重复执行
 * 得到同一份 JSON，避免每次生成都把整份文件重写一遍。
 *
 * 用法：
 *   node scripts/generate-initial-jobs.mjs
 *   MOCK_JOBS_DB=/path/to/public.db node scripts/generate-initial-jobs.mjs --frontend 30 --others 20
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildJobs,
  readRowsForJobs,
  resolveDbPath,
  runQuery
} from '../server/job-source.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const outPath = path.join(packageRoot, 'data', 'jobs.json')

function argValue(name, fallback) {
  const index = process.argv.indexOf(name)
  if (index === -1) return fallback
  const value = process.argv[index + 1]
  return value === undefined ? fallback : value
}

const frontendCount = Number(argValue('--frontend', 30))
const otherCount = Number(argValue('--others', 20))
const seed = Number(argValue('--seed', 20261107))
const total = frontendCount + otherCount
const CANDIDATE_LIMIT = 2000

function mulberry32(a) {
  return function random() {
    let t = (a += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const random = mulberry32(seed)

function shuffle(list) {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function parseJobRows(rows) {
  return rows
    .map((row) => {
      try {
        return JSON.parse(row.jobJson)
      } catch {
        return null
      }
    })
    .filter((job) => job?.encryptId)
}

function dedupeById(jobs) {
  const seen = new Set()
  return jobs.filter((job) => {
    if (seen.has(job.encryptId)) return false
    seen.add(job.encryptId)
    return true
  })
}

function parseJson(value) {
  if (typeof value !== 'string' || !value) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function isCompleteRow(row) {
  const job = parseJson(row.jobJson)
  const boss = parseJson(row.bossJson)
  const company = parseJson(row.companyJson)
  return Boolean(
    job?.jobName &&
      job?.positionName &&
      job?.salaryDesc &&
      job?.postDescription &&
      boss?.name &&
      company?.brandName
  )
}

function pickComplete(pool, count) {
  const jobs = dedupeById(pool)
  const rows = readRowsForJobs(dbPath, jobs)
  const complete = rows.filter(isCompleteRow)
  if (complete.length < count) {
    throw new Error(`候选职位不足：需要 ${count} 条，只有 ${complete.length} 条完整记录`)
  }
  return complete.slice(0, count)
}

if (!Number.isInteger(frontendCount) || frontendCount < 0) {
  throw new Error(`--frontend 必须是非负整数，收到：${frontendCount}`)
}
if (!Number.isInteger(otherCount) || otherCount < 0) {
  throw new Error(`--others 必须是非负整数，收到：${otherCount}`)
}
if (total <= 0) throw new Error('职位总数必须大于 0')

const dbPath = resolveDbPath()
if (!fs.existsSync(dbPath)) {
  console.error(`找不到职位库：${dbPath}`)
  console.error('用 GEEKGEEKRUN_HOME 指向运行时目录，或用 MOCK_JOBS_DB 直接指定 .db 文件')
  process.exit(1)
}

console.log(`[generate] 职位库：${dbPath}`)
console.log(`[generate] 目标：${frontendCount} 条前端 + ${otherCount} 条其他，seed=${seed}`)

const frontendPool = shuffle(
  parseJobRows(
    runQuery(
      dbPath,
      `SELECT dataAsJson AS jobJson FROM job_info_change_log
       WHERE json_extract(dataAsJson, '$.positionName') = '前端开发工程师'
       ORDER BY updateTime DESC, rowid DESC LIMIT ${CANDIDATE_LIMIT}`
    )
  )
).filter((job) => String(job.jobName || '').includes('前端'))

const otherPool = shuffle(
  parseJobRows(
    runQuery(
      dbPath,
      `SELECT dataAsJson AS jobJson FROM job_info_change_log
       WHERE COALESCE(json_extract(dataAsJson, '$.positionName'), '') NOT LIKE '%前端%'
         AND COALESCE(json_extract(dataAsJson, '$.jobName'), '') NOT LIKE '%前端%'
       ORDER BY updateTime DESC, rowid DESC LIMIT ${CANDIDATE_LIMIT}`
    )
  )
)

const frontendRows = pickComplete(frontendPool, frontendCount)
const otherRows = pickComplete(otherPool, otherCount)
const jobs = buildJobs([...frontendRows, ...otherRows], total)

if (jobs.length !== total) {
  throw new Error(`生成数量不符：期望 ${total}，实际 ${jobs.length}`)
}

const frontendBuilt = jobs.filter(
  (job) => job.detail.jobInfo.positionName === '前端开发工程师'
).length
if (frontendBuilt < frontendCount) {
  throw new Error(`前端职位数量不足：期望 ${frontendCount}，实际 ${frontendBuilt}`)
}

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      seed,
      counts: { frontend: frontendBuilt, other: jobs.length - frontendBuilt },
      jobs
    },
    null,
    2
  ) + '\n'
)

console.log(`[generate] 已写入 ${outPath}`)
console.log(`[generate] 前端 ${frontendBuilt} 条，其他 ${jobs.length - frontendBuilt} 条，共 ${jobs.length} 条`)
