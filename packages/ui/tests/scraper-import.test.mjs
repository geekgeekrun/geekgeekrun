import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Module } from 'node:module'
import { build } from 'esbuild'
import { adaptScraperRecords, scraperCapturedAt } from '../src/common/scraper-import.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const built = await build({ entryPoints: [path.join(here, '../src/renderer/src/features/RunDataTable/io.ts')],
  bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' })
const filename = path.join(here, 'scraper-io.generated.cjs'), loaded = new Module(filename)
loaded.filename = filename; loaded.paths = Module._nodeModulePaths(here)
loaded._compile(built.outputFiles[0].text, filename)
const { parseImportFile } = loaded.exports

test('scraper brands, stable IDs and missing JD are mapped without inventing recruiter names or task history', () => {
  const { rows, warnings, ignoredHeaders } = adaptScraperRecords([{ job_id: 'md5-from-scraper', encrypt_job_id: 'job001',
    encrypt_brand_id: 'brand', encrypt_boss_id: 'hr', title: 'Python', boss_name: '品牌', boss_title: '招聘经理',
    company_scale: '20-99人', salary: '200-300元/天', is_new: true }], { scraped_at: '2026-10-20T10:30:00' })
  assert.deepEqual([rows[0].encryptJobId, rows[0].companyName, rows[0].bossTitle], ['job001', '品牌', '招聘经理'])
  assert.deepEqual([rows[0].companyScaleLow, rows[0].companyScaleHigh], [20, 99])
  for (const field of ['bossName', 'job_id', 'firstSeenAt', 'firstSeenRunId', 'publishDate', 'is_new']) assert.equal(rows[0][field], undefined)
  assert.equal(rows[0].description, null)
  assert.equal(rows[0].sourceCapturedAt, '2026-10-20T10:30:00')
  assert.ok(warnings.some(w => w.includes('没有 JD')))
  assert.deepEqual(ignoredHeaders, ['is_new', 'job_id'])
})

test('CSV-only identifiers come from validated BOSS job links and ambiguous or untrusted IDs are skipped', () => {
  const rows = adaptScraperRecords([
    { job_id: 'md5-only' },
    { job_link: 'https://evil.example/job_detail/x.html' },
    { encrypt_job_id: 'direct', job_link: 'https://www.zhipin.com/job_detail/other.html' },
    { job_link: 'https://www.zhipin.com/job_detail/%2Fescape.html' },
    { encrypt_job_id: 123 },
    { job_link: 'https://www.zhipin.com/job_detail/00123~.html?securityId=ignored' }
  ]).rows
  assert.deepEqual(rows.map(r => r.encryptJobId), [null, null, null, null, null, '00123~'])
  assert.equal(scraperCapturedAt('not a date'), null)
  assert.equal(scraperCapturedAt('2026-10-20T10:30:00+08:00'), '2026-10-20T10:30:00+08:00')
})

test('real JSON file parsing recognizes the jobs container and provides a reviewable preview before any write', async () => {
  const file = new File([JSON.stringify({ scraped_at: '2026-10-20T10:30:00', keyword: 'Python', jobs: [
    { encrypt_job_id: 'job', title: 'Python 工程师', boss_name: '品牌', jd: 'Python\nSQL' }
  ] })], 'scraper.json')
  const parsed = await parseImportFile('jobLibrary', file, 'boss-zhipin-scraper')
  assert.equal(parsed.sourceFormat, 'boss-zhipin-scraper')
  assert.equal(parsed.rows[0].description, 'Python\nSQL')
  assert.equal(parsed.rows[0].sourceCapturedAt, '2026-10-20T10:30:00')
  assert.ok(parsed.mappedFields.some(field => field.key === 'encryptJobId'))
  assert.ok(parsed.warnings.length)
  await assert.rejects(parseImportFile('bossLibrary', file, 'boss-zhipin-scraper'), /仅支持/)
  await assert.rejects(parseImportFile('jobLibrary', file), /scraper/)
})

test('the real CSV parser accepts list/detail exports, preserves ID zeros and quoted multiline JD', async () => {
  const file = new File(['\ufeffjob_id,title,company,salary,job_link,jd\r\nmd5,实习生,品牌,200元/天,https://www.zhipin.com/job_detail/00123.html,"Python\nSQL"\r\n'], 'details.csv')
  const parsed = await parseImportFile('jobLibrary', file, 'boss-zhipin-scraper')
  assert.equal(parsed.rows[0].encryptJobId, '00123')
  assert.equal(parsed.rows[0].companyName, '品牌')
  assert.equal(parsed.rows[0].description, 'Python\nSQL')
  assert.equal(parsed.rows[0].sourceCapturedAt, null)
  assert.equal(parsed.rows[0].encryptBossId, null)
})

test('scraper v2.4 tags, boss_active_status, skills, welfare, dom_untrusted warning and companyFilter are adapted', async () => {
  const adapted = adaptScraperRecords([
    {
      encrypt_job_id: 'v24-a', title: 'AI Agent 工程师', boss_name: '字节跳动',
      salary: '30-50K·15薪', salary_source: 'api', location: '上海·闵行区·虹桥',
      tags: '3-5年 | 本科', boss_active_status: '刚刚活跃',
      skills: 'Python | RAG | Agent', welfare: '节日福利 | 零食下午茶'
    },
    {
      encrypt_job_id: 'v24-b', title: '前端工程师', boss_name: '其他公司',
      salary: '20-30K', salary_source: 'dom_untrusted',
      tags_list: '1-3年 | 硕士', boss_active_status: '在线'
    }
  ], { scraped_at: '2026-11-03T16:45:00', company_filter: '字节跳动,阿里巴巴' })
  assert.equal(adapted.rows[0].experienceName, '3-5年')
  assert.equal(adapted.rows[0].degreeName, '本科')
  assert.equal(adapted.rows[0].bossActiveStatus, '刚刚活跃')
  assert.equal(adapted.rows[0].importSkillTags, 'Python | RAG | Agent')
  assert.equal(adapted.rows[0].importWelfare, '节日福利 | 零食下午茶')
  assert.equal(adapted.rows[0].importCompanyFilter, '字节跳动,阿里巴巴')
  assert.ok(adapted.warnings.some(w => w.includes('dom_untrusted')))
  assert.ok(adapted.warnings.some(w => w.includes('字节跳动、阿里巴巴')))

  const file = new File([JSON.stringify({
    jobs: [
      { encrypt_job_id: 'keep-1', title: 'Agent', boss_name: '字节跳动', tags: '3-5年 | 本科', boss_active_status: '今日活跃' },
      { encrypt_job_id: 'drop-1', title: 'Java', boss_name: '无关公司' }
    ]
  })], 'v24.json')
  const filtered = await parseImportFile('jobLibrary', file, 'boss-zhipin-scraper', { companyFilter: '字节跳动、SHEIN' })
  assert.equal(filtered.rows.length, 1)
  assert.equal(filtered.rows[0].encryptJobId, 'keep-1')
  assert.ok(filtered.warnings.some(w => w.includes('筛除 1 行')))
})
