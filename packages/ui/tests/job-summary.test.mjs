import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
const compiled = await build({ entryPoints: [fileURLToPath(new URL('../src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/job-summary.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent' })
const { summarizeJobs, cleanDescription, extractDistrictFromAddress } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'))
import { buildJobOptimizationPrompt, formatJobSummaryMarkdown } from '../src/common/job-summary-report.mjs'
const row = (encryptJobId, description, extra = {}) => ({ encryptJobId, description, ...extra })

test('JD summary counts documents, aliases and whole skill names, never raw occurrences', () => {
  const summary = summarizeJobs([row('a', 'JavaScript JS Python python PYTHON；Node.js、C++、.NET'), row('a', 'Java'),
    row('b', 'Java SQL；google rusted，dockerized 不是技能'), row('c', null)])
  assert.deepEqual([summary.sampledJobs, summary.withDescription, summary.missingDescription], [3, 2, 1])
  for (const name of ['Java', 'JavaScript', 'Python', 'Node.js', 'C++', '.NET', 'SQL'])
    assert.deepEqual(summary.skills.find(s => s.term === name), { term: name, jobs: 1, percent: 50 })
  for (const name of ['Go', 'Rust', 'Docker']) assert.equal(summary.skills.find(s => s.term === name), undefined)
})

test('JD text cleanup excludes markup, scripts, contacts and recruiting boilerplate', () => {
  const text = '<p>熟练 Python &amp; SQL</p><script>Java Java</script><style>Rust</style> https://example.com/Go hr@example.com'
  assert.equal(cleanDescription(text), '熟练 Python & SQL')
  assert.equal(cleanDescription('&#x3c;script&#x3e;Java&#x3c;/script&#x3e;'), '')
  const summary = summarizeJobs([row('a', text), row('b', '熟练 岗位职责 公司 团队 数据仓库 数据仓库 数据仓库'), row('c', '<br> &nbsp;')])
  assert.equal(summary.withDescription, 2)
  assert.deepEqual(summary.skills.map(s => s.term).sort(), ['Python', 'SQL'])
  assert.ok(summary.terms.every(s => !['公司', '团队', '熟练', 'python', 'sql'].includes(s.term)))
  assert.ok(summary.terms.every(s => s.jobs === 1))
})

test('empty samples and unknown historical dates remain explicit', () => {
  const empty = summarizeJobs([])
  assert.deepEqual([empty.withDescription, empty.skills.length, empty.terms.length], [0, 0, 0])
  const summary = summarizeJobs([row('a', '', { discoveryOrigin: 'legacy' }),
    row('b', 'Python', { discoveryOrigin: 'import', firstSeenAt: '2026-10-19 00:00:00.000' }),
    row('c', 'Python', { discoveryOrigin: 'capture', firstSeenAt: '2026-10-20 00:00:00.000' })])
  assert.deepEqual(summary.origins, { capture: 1, import: 1, legacy: 1 })
  assert.equal(summary.unknownFirstSeen, 1)
  assert.equal(summary.firstSeenFrom, '2026-10-19 00:00:00.000')
  assert.equal(summary.firstSeenTo, '2026-10-20 00:00:00.000')
})

test('versioned aliases and Chinese skill phrases do not leak into the general word list', () => {
  const summary = summarizeJobs([row('a', 'Vue3、python3、ASP.NET；机器学习、机器学习、数据可视化')])
  assert.deepEqual(summary.skills.map(s => s.term).sort(), ['.NET', 'Python', 'Vue', '数据可视化', '机器学习'].sort())
  assert.deepEqual(summary.terms, [])
})

test('market summary aggregates salary percentiles, distributions, AI skills, BOSS noise filtering and prompt output', () => {
  assert.equal(extractDistrictFromAddress('上海·闵行区·虹桥'), '闵行区')
  assert.equal(extractDistrictFromAddress('北京海淀区中软大厦'), '海淀区')

  const summary = summarizeJobs([
    row('j1', '熟悉 AI Agent、RAG、MCP、微服务与分布式架构。竞争力分析 安全提示 工商信息 法定代表人 微信扫码分享', {
      salaryDesc: '20-30K·14薪', experienceName: '3-5年', degreeName: '本科',
      address: '上海·闵行区·虹桥', companyName: '字节跳动', companyScaleLow: 10000, companyScaleHigh: null,
      companyStageName: 'D轮及以上', companyIndustryName: '互联网', bossActiveStatus: '刚刚活跃',
      importSkillTags: 'LangGraph | VectorDB'
    }),
    row('j2', '负责高并发服务端开发，熟悉 Python 与 RAG 检索增强', {
      salaryDesc: '30-50K', experienceName: '5-10年', degreeName: '硕士',
      address: '上海市浦东新区张江路88号', companyName: '字节跳动', companyScaleLow: 10000, companyScaleHigh: null,
      companyStageName: '已上市', companyIndustryName: '人工智能', bossActiveStatus: '今日活跃'
    }),
    row('j3', '', {
      salaryDesc: '250-300元/天', experienceName: '在校生', degreeName: '本科',
      address: '北京海淀区中软大厦', companyName: '测试科技', bossActiveStatus: '在线',
      importSkillTags: 'Python | Prompt'
    }),
    row('j4', '', {
      salaryDesc: '\uE031\uE035-\uE032\uE035K', companyName: '加密样本'
    })
  ])

  assert.equal(summary.salaryStats.monthlyCount, 2)
  assert.equal(summary.salaryStats.minLowK, 20)
  assert.equal(summary.salaryStats.medianLowK, 25)
  assert.equal(summary.salaryStats.medianHighK, 40)
  assert.equal(summary.salaryStats.maxHighK, 50)
  assert.equal(summary.salaryStats.otherUnits.day, 1)
  assert.equal(summary.salaryStats.otherUnits.obfuscated, 1)
  assert.deepEqual(summary.companies[0], { term: '字节跳动', jobs: 2, percent: 50 })
  assert.ok(summary.districts.some(d => d.term === '闵行区'))
  assert.ok(summary.districts.some(d => d.term === '浦东新区'))
  assert.ok(summary.districts.some(d => d.term === '海淀区'))
  assert.ok(summary.bossActiveStatuses.some(a => a.term === '刚刚活跃'))
  assert.ok(summary.skills.some(s => s.term === 'AI Agent'))
  assert.ok(summary.skills.some(s => s.term === 'RAG' && s.jobs === 2))
  assert.ok(summary.skills.some(s => s.term === '微服务'))
  assert.ok(summary.importedSkills.some(s => s.term === 'LangGraph'))
  for (const noise of ['竞争力分析', '安全提示', '工商信息', '法定代表人', '微信扫码分享']) {
    assert.equal(summary.terms.find(t => t.term === noise), undefined, noise)
  }

  const md = formatJobSummaryMarkdown(summary, { keyword: 'AI Agent', city: '上海', companyFilter: '字节跳动' })
  assert.match(md, /岗位市场摘要：AI Agent @ 上海/)
  assert.match(md, /公司过滤：字节跳动/)
  assert.match(md, /月薪样本 2 条/)
  assert.match(md, /招聘者活跃/)

  const prompt = buildJobOptimizationPrompt(summary, { keyword: 'AI Agent', city: '上海', companyFilter: '字节跳动' })
  assert.match(prompt, /公司范围: 字节跳动/)
  assert.match(prompt, /不要虚构经历/)
  assert.match(prompt, /RAG/)
  assert.match(prompt, /LangGraph/)
})
