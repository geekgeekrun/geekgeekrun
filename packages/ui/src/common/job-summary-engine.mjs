// Shared local JD & job market analyzer used by both the Electron DB worker and the native CLI.
// Local, explainable dictionary matches; never reads private resumes or calls external APIs.
import { parseSalaryDetails } from '@geekgeekrun/utils/job-values.cjs'

const skillAliases = [
  ['Java', ['java']], ['JavaScript', ['javascript', 'js']], ['TypeScript', ['typescript', 'ts']],
  ['Python', ['python', 'python3', 'python2']], ['Go', ['golang', 'go']], ['C++', ['c++']], ['C#', ['c#']],
  ['.NET', ['.net', 'dotnet', 'asp.net']], ['PHP', ['php']], ['Rust', ['rust']], ['Swift', ['swift']],
  ['Kotlin', ['kotlin']], ['SQL', ['sql']], ['HTML', ['html', 'html5']], ['CSS', ['css', 'css3']],
  ['Vue', ['vue', 'vue2', 'vue3', 'vue.js', 'vuejs']], ['React', ['react', 'react.js', 'reactjs']],
  ['Next.js', ['next.js', 'nextjs']], ['Angular', ['angular']], ['Node.js', ['node.js', 'nodejs']],
  ['NestJS', ['nestjs', 'nest.js']], ['Electron', ['electron']], ['Flutter', ['flutter']],
  ['React Native', ['react native']], ['小程序', ['小程序', '微信小程序']],
  ['Spring', ['spring', 'springboot', 'spring boot']], ['Spring Cloud', ['spring cloud', 'springcloud']],
  ['MyBatis', ['mybatis', 'mybatis-plus']], ['Django', ['django']], ['Flask', ['flask']], ['FastAPI', ['fastapi']],
  ['MySQL', ['mysql']], ['PostgreSQL', ['postgresql', 'postgres']], ['Redis', ['redis']],
  ['MongoDB', ['mongodb']], ['Oracle', ['oracle']], ['ClickHouse', ['clickhouse']],
  ['Elasticsearch', ['elasticsearch']], ['Kafka', ['kafka']], ['RabbitMQ', ['rabbitmq']],
  ['Nginx', ['nginx']], ['gRPC', ['grpc']], ['GraphQL', ['graphql']], ['WebSocket', ['websocket']],
  ['Docker', ['docker']], ['Kubernetes', ['kubernetes', 'k8s']], ['Linux', ['linux']], ['Git', ['git']],
  ['CI/CD', ['ci/cd', 'cicd']], ['AWS', ['aws']], ['Azure', ['azure']],
  ['微服务', ['微服务']], ['分布式', ['分布式']], ['高并发', ['高并发']],
  ['Hadoop', ['hadoop']], ['Spark', ['spark']], ['Flink', ['flink']],
  ['PyTorch', ['pytorch']], ['TensorFlow', ['tensorflow']], ['LLM', ['llm', '大语言模型', '大模型']],
  ['AI Agent', ['ai agent', 'agent', '智能体']], ['RAG', ['rag', '检索增强']],
  ['Prompt', ['prompt', '提示词工程', 'prompt engineering']], ['LangChain', ['langchain', 'langgraph']],
  ['MCP', ['mcp']], ['AIGC', ['aigc']],
  ['机器学习', ['机器学习', 'machine learning']], ['深度学习', ['深度学习', 'deep learning']],
  ['计算机视觉', ['计算机视觉', 'computer vision']], ['自然语言处理', ['自然语言处理', 'nlp']],
  ['数据分析', ['数据分析']], ['数据建模', ['数据建模']], ['数据可视化', ['数据可视化']],
  ['Excel', ['excel']], ['Power BI', ['power bi', 'powerbi']], ['Tableau', ['tableau']],
  ['Figma', ['figma']], ['Sketch', ['sketch']], ['Photoshop', ['photoshop', 'ps']],
  ['Illustrator', ['illustrator']], ['AutoCAD', ['autocad', 'cad']], ['SolidWorks', ['solidworks']],
  ['PRD', ['prd']], ['原型设计', ['原型设计']], ['用户研究', ['用户研究']], ['交互设计', ['交互设计']],
  ['项目管理', ['项目管理']], ['需求分析', ['需求分析']], ['敏捷开发', ['敏捷开发', 'agile']],
  ['自动化测试', ['自动化测试']], ['性能测试', ['性能测试']], ['Selenium', ['selenium']],
  ['Playwright', ['playwright']], ['JMeter', ['jmeter']], ['单片机', ['单片机']],
  ['嵌入式', ['嵌入式']], ['PLC', ['plc']], ['电路设计', ['电路设计']],
  ['财务分析', ['财务分析']], ['成本核算', ['成本核算']], ['预算管理', ['预算管理']],
  ['税务', ['税务']], ['会计', ['会计']], ['SAP', ['sap']], ['ERP', ['erp']],
  ['供应链', ['供应链']], ['采购', ['采购']], ['客户开发', ['客户开发']],
  ['商务谈判', ['商务谈判']], ['市场调研', ['市场调研']], ['SEO', ['seo']],
  ['SEM', ['sem']], ['内容运营', ['内容运营']], ['用户运营', ['用户运营']],
  ['直播', ['直播']], ['短视频', ['短视频']], ['剪辑', ['剪辑']],
  ['英语', ['英语', 'english']], ['日语', ['日语']], ['韩语', ['韩语']]
]
const escape = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const skills = skillAliases.map(([term, aliases]) => ({
  term,
  patterns: aliases.map(alias =>
    /[a-z]/i.test(alias)
      ? new RegExp(`(?<![a-z0-9_])${escape(alias)}(?![a-z0-9_])`, 'i')
      : new RegExp(escape(alias))
  )
}))
const knownSkillWords = new Set(skillAliases.flatMap(([label, aliases]) => [label, ...aliases].map(s => s.toLowerCase())))

// Recruiting boilerplate + BOSS detail page chrome / safety notice / business-registration noise.
const stopWords = new Set(
  `岗位 职位 职责 任职 资格 要求 负责 工作 公司 我们 团队 具有 具备 能够 可以 熟悉 熟练 熟练掌握 掌握 了解 精通 优先 经验 相关 以上 以下 及其 以及 进行 完成 参与 协助 其他 能力 良好 较强 一定 独立 职业 专业 学历 本科 专科 大专 毕业 应届 学生 实习 全职 兼职 任职资格 工作职责 岗位职责 岗位要求 任职要求 岗位描述 工作内容 薪资 福利 待遇 五险 一金 年终奖 双休 休假 上班 下班 时间 薪酬 发展 提供 加入 一起 环境 氛围 面议 沟通 责任心 责任 团队合作 精神 意识 积极 热爱 认真 踏实 优秀 持续 不限 最好 欢迎 技能 技术 使用 应用 包括 通过 对于 根据 支持 业务 需求 项目 产品 设计 开发 维护 管理 运营 系统 平台 服务 等等 等的 一个 各种 这种 方面 之间 例如 如下 不仅 同时 保证 确保 实现 解决 提升 提高 优化
   职位描述 查看全部 搜索 更多职位 看过该职位的 人还看了 精选职位 城市招聘 热门职位 推荐公司 热门企业 公司介绍 工作地址 点击查看地图 工商信息 公司名称 竞争力 竞争力分析 安全提示 包括但不限于 查看完整个人 个人综合排名 在人中排名第 你在 位置 微信扫码分享 极好 一般 举报 法定代表人 成立日期 企业类型 经营状态 注册资金 有限责任公司 存续 违法 违规行为 扣押求职者证 收取求职者财 异地入职 异地参加培训 请立即举报 严禁用人 招聘者 求职者 上海 北京 深圳 杭州 广州 成都 南京 苏州 武汉 工程师 开发工程师 研发工程师
   the and or of to in for with on a an is are we you your our be as by at from have will can this that it not work job team company experience skills required responsibilities ability requirements boss pdd http https www com cn`
    .split(/\s+/)
    .filter(Boolean)
)

export function cleanDescription(value) {
  if (typeof value !== 'string') return ''
  let text = value.normalize('NFKC')
  text = text.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => {
    const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
  }).replace(/&(nbsp|amp|lt|gt|quot|apos);/gi, (_, name) =>
    ({ nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name.toLowerCase()])
  return text.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/\s+/g, ' ').trim()
}

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })

const ranked = (counts, denominator, limit = 20) =>
  [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .slice(0, limit)
    .map(([term, jobs]) => ({
      term,
      jobs,
      percent: denominator ? Math.round((jobs / denominator) * 1000) / 10 : 0
    }))

function round1(value) {
  return Math.round(value * 10) / 10
}

function percentile(sorted, p) {
  if (!sorted.length) return null
  if (sorted.length === 1) return round1(sorted[0])
  const index = (sorted.length - 1) * p
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return round1(sorted[lower])
  const weight = index - lower
  return round1(sorted[lower] * (1 - weight) + sorted[upper] * weight)
}

const BARE_PROVINCE_PREFIXES = [
  '黑龙江', '内蒙古', '广东', '浙江', '江苏', '四川', '湖北', '湖南', '福建', '山东',
  '河南', '河北', '陕西', '辽宁', '吉林', '安徽', '江西', '山西', '云南', '贵州',
  '广西', '海南', '甘肃', '青海', '宁夏', '新疆', '西藏'
]
const BARE_CITY_PREFIXES = [
  '乌鲁木齐', '呼和浩特', '哈尔滨', '石家庄',
  '北京', '上海', '广州', '深圳', '杭州', '成都', '南京', '武汉', '苏州', '西安',
  '重庆', '天津', '长沙', '郑州', '青岛', '大连', '宁波', '厦门', '福州', '合肥',
  '济南', '沈阳', '长春', '昆明', '贵阳', '南宁', '南昌', '太原', '无锡', '佛山',
  '东莞', '珠海', '惠州', '中山', '温州', '嘉兴', '绍兴', '金华', '常州', '南通',
  '徐州', '扬州', '烟台', '潍坊', '泉州', '海口', '三亚', '兰州', '银川', '西宁',
  '拉萨', '香港', '澳门', '台北'
]
const DISTRICT_HEAD_RE = /^([\u4e00-\u9fff]{0,4}(?:高新技术产业开发区|经济技术开发区|高新区|经开区|开发区|工业园区|自贸区|示范区|新区)|[\u4e00-\u9fff]{1,4}(?:区|县|旗))/

export function extractDistrictFromAddress(address) {
  const raw = typeof address === 'string' ? address.trim() : ''
  if (!raw) return ''
  const dotParts = raw.split(/[·•]/).map(part => part.trim()).filter(Boolean)
  if (dotParts.length >= 2) return dotParts[1]

  const afterProvince = raw.replace(/^[\u4e00-\u9fff]{2,7}(?:省|自治区|特别行政区)/, '')
  let rest = afterProvince.replace(/^[\u4e00-\u9fff]{2,6}(?:市|自治州)/, '')
  if (rest === afterProvince) {
    if (afterProvince === raw) {
      for (const prov of BARE_PROVINCE_PREFIXES) {
        if (rest.startsWith(prov) && rest.length > prov.length + 1) {
          rest = rest.slice(prov.length)
          break
        }
      }
    }
    for (const city of BARE_CITY_PREFIXES) {
      if (rest.startsWith(city)) {
        const afterCity = rest.slice(city.length)
        if (DISTRICT_HEAD_RE.test(afterCity)) {
          rest = afterCity
          break
        }
      }
    }
  }
  const headMatch = rest.match(DISTRICT_HEAD_RE)
  if (headMatch?.[1]) return headMatch[1]
  return dotParts[0]?.slice(0, 12) || ''
}

export function formatCompanyScaleBucket(low, high) {
  const min = typeof low === 'number' && Number.isFinite(low) ? low : null
  const max = typeof high === 'number' && Number.isFinite(high) ? high : null
  if (min != null && max != null) return `${min}-${max}人`
  if (min != null) return `${min}人以上`
  if (max != null) return `${max}人以下`
  return ''
}

function bump(map, raw) {
  const key = typeof raw === 'string' ? raw.trim() : ''
  if (!key) return
  map.set(key, (map.get(key) || 0) + 1)
}

function emptySalaryStats() {
  return {
    monthlyCount: 0,
    minLowK: null,
    p25LowK: null,
    medianLowK: null,
    p75LowK: null,
    medianHighK: null,
    maxHighK: null,
    avgMidK: null,
    medianMidK: null,
    otherUnits: { day: 0, hour: 0, year: 0, negotiable: 0, obfuscated: 0, unknown: 0 }
  }
}

function resolveRowSalary(row) {
  if (typeof row.salaryDesc === 'string' && row.salaryDesc.trim()) {
    return parseSalaryDetails(row.salaryDesc)
  }
  if (row.salaryUnit === 'month' && typeof row.salaryAmountLow === 'number' && Number.isFinite(row.salaryAmountLow)) {
    const high = typeof row.salaryAmountHigh === 'number' && Number.isFinite(row.salaryAmountHigh)
      ? row.salaryAmountHigh
      : row.salaryAmountLow
    return { raw: `${row.salaryAmountLow / 1000}-${high / 1000}K`, low: row.salaryAmountLow, high, unit: 'month', month: null, status: 'parsed' }
  }
  if (typeof row.salaryLow === 'number' && Number.isFinite(row.salaryLow) && (!row.salaryUnit || row.salaryUnit === 'month')) {
    const high = typeof row.salaryHigh === 'number' && Number.isFinite(row.salaryHigh) ? row.salaryHigh : row.salaryLow
    return { raw: `${row.salaryLow}-${high}K`, low: row.salaryLow * 1000, high: high * 1000, unit: 'month', month: null, status: 'parsed' }
  }
  if (row.salaryUnit === 'day' || row.salaryUnit === 'hour' || row.salaryUnit === 'year') {
    return { raw: '', low: row.salaryAmountLow ?? null, high: row.salaryAmountHigh ?? null, unit: row.salaryUnit, month: null, status: 'parsed' }
  }
  return null
}

export function summarizeJobs(rows, totalJobs, sampleLimit) {
  const result = {
    totalJobs: totalJobs ?? 0,
    sampledJobs: 0,
    sampleLimit: sampleLimit ?? 0,
    withDescription: 0,
    missingDescription: 0,
    truncatedDescriptions: 0,
    firstSeenFrom: null,
    firstSeenTo: null,
    unknownFirstSeen: 0,
    origins: { capture: 0, import: 0, legacy: 0 },
    salaryStats: emptySalaryStats(),
    salaryRanges: [],
    experience: [],
    degrees: [],
    districts: [],
    companies: [],
    companyScales: [],
    companyStages: [],
    companyIndustries: [],
    bossActiveStatuses: [],
    importedSkills: [],
    skills: [],
    terms: []
  }

  const seen = new Set()
  const skillCounts = new Map()
  const wordCounts = new Map()
  const salaryRangeCounts = new Map()
  const experienceCounts = new Map()
  const degreeCounts = new Map()
  const districtCounts = new Map()
  const companyCounts = new Map()
  const scaleCounts = new Map()
  const stageCounts = new Map()
  const industryCounts = new Map()
  const activeCounts = new Map()
  const importedSkillCounts = new Map()
  const monthlyLows = []
  const monthlyHighs = []
  const monthlyMids = []

  for (const row of rows) {
    if (!row?.encryptJobId || seen.has(row.encryptJobId)) continue
    seen.add(row.encryptJobId)
    result.sampledJobs++
    const origin = row.discoveryOrigin
    result.origins[origin === 'capture' || origin === 'import' ? origin : 'legacy']++
    if (row.firstSeenAt) {
      if (!result.firstSeenFrom || row.firstSeenAt < result.firstSeenFrom) result.firstSeenFrom = row.firstSeenAt
      if (!result.firstSeenTo || row.firstSeenAt > result.firstSeenTo) result.firstSeenTo = row.firstSeenAt
    } else result.unknownFirstSeen++
    if (row.textTruncated) result.truncatedDescriptions++

    const salaryText = typeof row.salaryDesc === 'string' && row.salaryDesc.trim()
      ? row.salaryDesc.trim()
      : (typeof row.salaryLow === 'number' && typeof row.salaryHigh === 'number' && (!row.salaryUnit || row.salaryUnit === 'month'))
        ? `${row.salaryLow}-${row.salaryHigh}K`
        : ''
    if (salaryText) bump(salaryRangeCounts, salaryText)

    const parsedSalary = resolveRowSalary(row)
    if (parsedSalary) {
      if (parsedSalary.status === 'parsed' && parsedSalary.unit === 'month' && parsedSalary.low != null && parsedSalary.high != null) {
        const lowK = parsedSalary.low / 1000
        const highK = parsedSalary.high / 1000
        monthlyLows.push(lowK)
        monthlyHighs.push(highK)
        monthlyMids.push((lowK + highK) / 2)
      } else if (parsedSalary.status === 'parsed' && (parsedSalary.unit === 'day' || parsedSalary.unit === 'hour' || parsedSalary.unit === 'year')) {
        result.salaryStats.otherUnits[parsedSalary.unit]++
      } else if (parsedSalary.status === 'negotiable') {
        result.salaryStats.otherUnits.negotiable++
      } else if (parsedSalary.status === 'obfuscated') {
        result.salaryStats.otherUnits.obfuscated++
      } else {
        result.salaryStats.otherUnits.unknown++
      }
    }

    bump(experienceCounts, row.experienceName)
    bump(degreeCounts, row.degreeName)
    bump(districtCounts, extractDistrictFromAddress(row.address))
    bump(companyCounts, row.companyName)
    bump(scaleCounts, formatCompanyScaleBucket(row.companyScaleLow, row.companyScaleHigh))
    bump(stageCounts, row.companyStageName)
    bump(industryCounts, row.companyIndustryName)
    bump(activeCounts, row.bossActiveStatus)

    if (typeof row.importSkillTags === 'string' && row.importSkillTags.trim()) {
      const seenRowTags = new Set()
      for (const rawTag of row.importSkillTags.replace(/｜/g, '|').split('|')) {
        const tag = rawTag.trim()
        const key = tag.toLowerCase()
        if (!tag || seenRowTags.has(key) || stopWords.has(key)) continue
        seenRowTags.add(key)
        importedSkillCounts.set(tag, (importedSkillCounts.get(tag) || 0) + 1)
      }
    }

    const text = cleanDescription(row.description)
    if (!text) {
      result.missingDescription++
      continue
    }
    result.withDescription++
    let termText = text
    for (const skill of skills) {
      if (skill.patterns.some(pattern => pattern.test(text))) {
        skillCounts.set(skill.term, (skillCounts.get(skill.term) || 0) + 1)
        for (const pattern of skill.patterns) termText = termText.replace(new RegExp(pattern.source, 'gi'), ' ')
      }
    }
    const terms = new Set()
    for (const part of segmenter.segment(termText)) {
      const term = part.segment.toLowerCase()
      if (
        !part.isWordLike ||
        !/^[\p{Script=Han}a-z][\p{Script=Han}a-z0-9+#.-]{1,23}$/u.test(term) ||
        stopWords.has(term) ||
        knownSkillWords.has(term)
      ) continue
      terms.add(term)
    }
    for (const term of terms) wordCounts.set(term, (wordCounts.get(term) || 0) + 1)
  }

  if (monthlyLows.length) {
    monthlyLows.sort((a, b) => a - b)
    monthlyHighs.sort((a, b) => a - b)
    monthlyMids.sort((a, b) => a - b)
    result.salaryStats.monthlyCount = monthlyLows.length
    result.salaryStats.minLowK = round1(monthlyLows[0])
    result.salaryStats.p25LowK = percentile(monthlyLows, 0.25)
    result.salaryStats.medianLowK = percentile(monthlyLows, 0.5)
    result.salaryStats.p75LowK = percentile(monthlyLows, 0.75)
    result.salaryStats.medianHighK = percentile(monthlyHighs, 0.5)
    result.salaryStats.maxHighK = round1(monthlyHighs[monthlyHighs.length - 1])
    result.salaryStats.avgMidK = round1(monthlyMids.reduce((acc, v) => acc + v, 0) / monthlyMids.length)
    result.salaryStats.medianMidK = percentile(monthlyMids, 0.5)
  }

  result.salaryRanges = ranked(salaryRangeCounts, result.sampledJobs, 15)
  result.experience = ranked(experienceCounts, result.sampledJobs, 10)
  result.degrees = ranked(degreeCounts, result.sampledJobs, 10)
  result.districts = ranked(districtCounts, result.sampledJobs, 12)
  result.companies = ranked(companyCounts, result.sampledJobs, 15)
  result.companyScales = ranked(scaleCounts, result.sampledJobs, 10)
  result.companyStages = ranked(stageCounts, result.sampledJobs, 10)
  result.companyIndustries = ranked(industryCounts, result.sampledJobs, 12)
  result.bossActiveStatuses = ranked(activeCounts, result.sampledJobs, 10)
  result.importedSkills = ranked(importedSkillCounts, result.sampledJobs, 20)
  result.skills = ranked(skillCounts, result.withDescription, 20)
  result.terms = ranked(wordCounts, result.withDescription, 20)
  result.totalJobs = totalJobs ?? result.sampledJobs
  result.sampleLimit = sampleLimit ?? result.sampledJobs
  return result
}
