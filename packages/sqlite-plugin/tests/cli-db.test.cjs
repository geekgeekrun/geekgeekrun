const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

let Database
try { Database = require('better-sqlite3'); new Database(':memory:').close() } catch { Database = null }
const skip = !Database && 'Requires native SQLite'

test('CLI import, summary, export (scraper-json/csv) and strict diff work end-to-end on real SQLite', { skip }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cli-db-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const dbPath = path.join(dir, 'public.db')
  const scraperJson = path.join(dir, 'scraper.json')
  const exportedJson = path.join(dir, 'exported-scraper.json')
  const exportedCsv = path.join(dir, 'exported-scraper.csv')

  fs.writeFileSync(scraperJson, JSON.stringify({
    keyword: 'AI Agent',
    city: '上海',
    scraped_at: '2026-11-03T16:45:00',
    jobs: [
      {
        encrypt_job_id: 'job-alpha', title: 'AI Agent 工程师', boss_name: '字节跳动',
        encrypt_brand_id: 'brand-a', encrypt_boss_id: 'boss-a', boss_title: '技术经理',
        boss_active_status: '刚刚活跃', tags: '3-5年 | 本科', salary: '30-50K·15薪',
        location: '上海·闵行区·虹桥', skills: 'Python | RAG', welfare: '零食下午茶',
        jd: '负责 AI Agent 与 RAG 系统开发'
      },
      {
        encrypt_job_id: 'job-beta', title: '后端工程师', boss_name: 'SHEIN',
        boss_active_status: '在线', tags: '5-10年 | 硕士', salary: '25-40K',
        location: '上海·长宁区', jd: '负责微服务与高并发系统建设'
      }
    ]
  }))

  const { runCli } = await import(pathToFileURL(path.resolve(__dirname, '../../geek-auto-start-chat-with-boss/cli.mjs')).href)
  const run = async argv => {
    const out = [], err = []
    const code = await runCli(argv, {
      stdout: line => out.push(String(line)),
      stderr: line => err.push(String(line))
    })
    return { code, out: out.join('\n'), err: err.join('\n') }
  }

  const imp = await run(['import', scraperJson, '--db', dbPath, '--json'])
  assert.equal(imp.code, 0, imp.err)
  assert.equal(JSON.parse(imp.out).inserted, 2)

  const sum = await run(['summary', '--db', dbPath, '--company', '字节跳动', '--json'])
  assert.equal(sum.code, 0, sum.err)
  const parsedSum = JSON.parse(sum.out)
  assert.equal(parsedSum.summary.sampledJobs, 1)
  assert.equal(parsedSum.summary.salaryStats.medianLowK, 30)
  assert.match(parsedSum.prompt, /字节跳动/)

  const expJson = await run(['export', exportedJson, '--db', dbPath, '--format', 'scraper-json', '--company', '字节跳动,SHEIN'])
  assert.equal(expJson.code, 0, expJson.err)
  const expPayload = JSON.parse(fs.readFileSync(exportedJson, 'utf8'))
  assert.equal(expPayload.total, 2)
  assert.ok(expPayload.jobs.some(j => j.encrypt_job_id === 'job-alpha' && j.boss_active_status === '刚刚活跃'))

  const expCsv = await run(['export', exportedCsv, '--db', dbPath, '--format', 'scraper-csv'])
  assert.equal(expCsv.code, 0, expCsv.err)
  const csvText = fs.readFileSync(exportedCsv, 'utf8')
  assert.ok(csvText.startsWith('\uFEFF'))
  assert.match(csvText, /job-alpha/)

  // Verify strict diff command with real scoped runs and invalid explicit --diff-base rejection.
  const plugin = require('../dist/index.js')
  const { bindJobRunScope } = require('../dist/job-run-comparison.js')
  const { saveCapturedJob } = require('../dist/job-discovery.js')
  const ds = await plugin.initDb(dbPath)
  ds.setOptions({ logging: false })
  try {
    const db = ds.driver.databaseConnection
    const sig = 'v1:' + 'c'.repeat(64)
    bindJobRunScope(db, 1, 'acc-1', sig)
    saveCapturedJob(db, { encryptJobId: 'job-alpha', jobName: 'AI', positionName: '', experienceName: '', description: '', encryptBossId: '', encryptCompanyId: '' }, 1)
    bindJobRunScope(db, 2, 'acc-1', sig)
    saveCapturedJob(db, { encryptJobId: 'job-alpha', jobName: 'AI', positionName: '', experienceName: '', description: '', encryptBossId: '', encryptCompanyId: '' }, 2)
    saveCapturedJob(db, { encryptJobId: 'job-beta', jobName: 'Backend', positionName: '', experienceName: '', description: '', encryptBossId: '', encryptCompanyId: '' }, 2)
  } finally {
    await ds.destroy()
  }

  const diffOk = await run(['diff', '--run-id', '2', '--diff-base', '1', '--db', dbPath, '--json'])
  assert.equal(diffOk.code, 0, diffOk.err)
  const diffData = JSON.parse(diffOk.out)
  assert.equal(diffData.comparison.baselineRunId, 1)
  assert.equal(diffData.comparison.added, 1)
  assert.equal(diffData.comparison.retained, 1)
  assert.equal(diffData.baselines.length, 1)

  // Explicit invalid --diff-base fails loudly (exit code 1) instead of silently marking all jobs new.
  const diffBad = await run(['diff', '--run-id', '2', '--diff-base', '999', '--db', dbPath])
  assert.equal(diffBad.code, 1)
  assert.match(diffBad.err, /基准/)
})
