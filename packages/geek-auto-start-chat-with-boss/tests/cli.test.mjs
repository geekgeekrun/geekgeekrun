import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runCli } from '../cli.mjs'
import { buildCollectConfigFromCli, formatCsv, parseCsv } from '../cli-lib.mjs'

function captureCli(argv, deps = {}) {
  const out = [], err = []
  return runCli(argv, {
    ...deps,
    stdout: line => out.push(String(line)),
    stderr: line => err.push(String(line))
  }).then(code => ({ code, out: out.join('\n'), err: err.join('\n') }))
}

test('CSV round-trip preserves UTF-8 BOM, leading zeros, embedded quotes and multiline JDs', () => {
  const rows = [
    { id: '00123', title: 'AI "Agent" 工程师', jd: '第一行\n第二行,含逗号' }
  ]
  const csv = formatCsv(['id', 'title', 'jd'], rows)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.deepEqual(parseCsv(csv), rows)
})

test('CLI catalog and offline check commands work without browser or database', async () => {
  const cities = await captureCli(['cities', '赣州', '--json'])
  assert.equal(cities.code, 0)
  assert.deepEqual(JSON.parse(cities.out).cities, [{ name: '赣州', code: '101240700' }])

  const positions = await captureCli(['positions', 'Python', '--json'])
  assert.equal(positions.code, 0)
  assert.ok(JSON.parse(positions.out).positions.some(p => p.code === '100109'))

  const filters = await captureCli(['filters', '--json'])
  assert.equal(filters.code, 0)
  assert.equal(JSON.parse(filters.out).stage['已上市'], '807')

  const checkOk = await captureCli(['check', '--offline', '--db', '/mock/public.db', '--json'], {
    detectBrowser: () => ({ browser: 'Chrome', executablePath: '/mock/chrome' }),
    readCookies: () => [{ name: 'wt2', value: 'v', domain: '.zhipin.com' }]
  })
  assert.equal(checkOk.code, 0)
  assert.equal(JSON.parse(checkOk.out).ready, true)

  const checkMissing = await captureCli(['check', '--offline', '--db', '/mock/public.db', '--json'], {
    detectBrowser: () => null,
    readCookies: () => []
  })
  assert.equal(checkMissing.code, 1)
  assert.equal(JSON.parse(checkMissing.out).ready, false)
})

test('CLI summary reads external boss-zhipin-scraper list+detail files, filters by company and outputs prompt', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cli-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const listPath = path.join(dir, 'boss_jobs_20261103_1200.json')
  const detailPath = path.join(dir, 'boss_details_20261103_1200.json')
  const outPath = path.join(dir, 'summary.md')
  fs.writeFileSync(listPath, JSON.stringify({
    keyword: 'AI Agent',
    city: '上海',
    scraped_at: '2026-11-03T12:00:00',
    jobs: [
      { encrypt_job_id: 'a1', title: 'Agent 研发', boss_name: '字节跳动', salary: '30-50K', location: '上海·闵行区·虹桥', tags: '3-5年 | 本科', boss_active_status: '在线' },
      { encrypt_job_id: 'b2', title: 'Java 研发', boss_name: '其他公司', salary: '15-20K', location: '上海·徐汇区', tags: '1-3年 | 本科' }
    ]
  }))
  fs.writeFileSync(detailPath, JSON.stringify([
    { job_link: 'https://www.zhipin.com/job_detail/a1.html', boss_active_status: '刚刚活跃', jd: '精通 Python、RAG、AI Agent 与分布式系统。安全提示 工商信息' },
    { job_link: 'https://www.zhipin.com/job_detail/b2.html', jd: '熟悉 PHP 与传统外包项目' }
  ]))

  const res = await captureCli([
    'summary', '--input', listPath, '--details', detailPath,
    '--company', '字节跳动', '--out', outPath
  ])
  assert.equal(res.code, 0)
  const report = fs.readFileSync(outPath, 'utf8')
  assert.match(report, /筛选岗位：1 条/)
  assert.match(report, /公司过滤：字节跳动/)
  assert.match(report, /刚刚活跃/)
  assert.match(report, /RAG/)
  assert.equal(report.includes('PHP'), false)
  assert.match(report, /不要虚构经历/)

  // Company filter yielding 0 matches must not leak out-of-scope JDs into summary.
  const emptyRes = await captureCli([
    'summary', '--input', listPath, '--details', detailPath, '--company', '不存在的公司', '--json'
  ])
  assert.equal(emptyRes.code, 0)
  const emptyJson = JSON.parse(emptyRes.out)
  assert.equal(emptyJson.summary.sampledJobs, 0)
  assert.equal(emptyJson.summary.withDescription, 0)
  assert.deepEqual(emptyJson.summary.skills, [])
})

test('CLI import --dry-run and collect --dry-run enforce validation and strict collect-only safety', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cli-dry-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const csvPath = path.join(dir, 'scraper.csv')
  fs.writeFileSync(csvPath, '\uFEFFjob_id,title,boss_name,salary,job_link,boss_active_status\r\nmd5,Agent,字节跳动,30-50K,https://www.zhipin.com/job_detail/j001.html,今日活跃\r\n')

  const dryImport = await captureCli(['import', csvPath, '--dry-run', '--json'])
  assert.equal(dryImport.code, 0)
  const preview = JSON.parse(dryImport.out)
  assert.equal(preview.format, 'boss-zhipin-scraper')
  assert.equal(preview.validIdRows, 1)

  const dryCollect = await captureCli([
    'collect', '--keyword', 'AI Agent', '--city', '上海市', '--position', '100109',
    '--company', '字节跳动，阿里巴巴', '--salary', '406', '--stage', '807', '--dry-run', '--json'
  ], { readBaseConfig: () => ({}) })
  assert.equal(dryCollect.code, 0)
  const plan = JSON.parse(dryCollect.out)
  assert.equal(plan.mode, 'collect')
  assert.deepEqual(plan.city, { name: '上海', code: '101020100' })
  assert.deepEqual(plan.companies, ['字节跳动', '阿里巴巴'])
  assert.match(plan.scopeSignature, /^v1:[a-f0-9]{64}$/)

  const built = buildCollectConfigFromCli({ keyword: 'Python', city: '上海' })
  assert.equal(built.config['boss.json'].autoChatRunMode, 'collect')

  const badCity = await captureCli(['collect', '--keyword', 'Python', '--city', '无效城市', '--dry-run'], {
    readBaseConfig: () => ({})
  })
  assert.equal(badCity.code, 1)
  assert.match(badCity.err, /无法解析城市/)
})
