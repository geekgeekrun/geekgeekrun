// Pure Markdown market summary & job-search optimization prompt builders.
// Grounded strictly in observed sample statistics; never reads private resumes or invents scores.

function formatItems(items = [], limit = 10, empty = '暂无') {
  const slice = (Array.isArray(items) ? items : []).slice(0, limit)
  if (!slice.length) return empty
  return slice.map(item => `${item.term}(${item.jobs})`).join('、')
}

function dedupeNames(lists, limit = 16) {
  const seen = new Set()
  const out = []
  for (const list of lists) {
    for (const item of list || []) {
      const term = String(item?.term || '').trim()
      if (!term) continue
      const key = term.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(term)
      if (out.length >= limit) return out
    }
  }
  return out
}

export function formatSalaryStatsLine(salaryStats) {
  if (!salaryStats) return '暂无可解析薪资'
  const parts = []
  if (salaryStats.monthlyCount > 0) {
    parts.push(
      `月薪样本 ${salaryStats.monthlyCount} 条：下限中位数 ${salaryStats.medianLowK}K（P25–P75: ${salaryStats.p25LowK}–${salaryStats.p75LowK}K），上限中位数 ${salaryStats.medianHighK}K，中位均薪 ${salaryStats.medianMidK}K（范围 ${salaryStats.minLowK}–${salaryStats.maxHighK}K）`
    )
  }
  const other = salaryStats.otherUnits || {}
  const otherLabels = [
    ['day', '日薪'],
    ['hour', '时薪'],
    ['year', '年薪'],
    ['negotiable', '面议'],
    ['obfuscated', '加密字体未明文'],
    ['unknown', '未标注/无法识别']
  ]
    .filter(([key]) => Number(other[key]) > 0)
    .map(([key, label]) => `${label} ${other[key]}`)
  if (otherLabels.length) parts.push(`非月薪/其他：${otherLabels.join('、')}`)
  return parts.length ? parts.join('；') : '暂无可解析薪资'
}

export function formatJobSummaryMarkdown(summary, context = {}) {
  const titleParts = [
    String(context.keyword || '').trim() || '当前筛选岗位',
    String(context.city || '').trim()
  ].filter(Boolean)
  const title = titleParts.join(' @ ')
  const companyFilter = String(context.companyFilter || '').trim()
  const top = Math.max(1, Number(context.top) || 10)
  const lines = [
    `# 岗位市场摘要：${title}`,
    '',
    `- 筛选岗位：${summary.totalJobs} 条（分析样本 ${summary.sampledJobs} 条，有 JD ${summary.withDescription} 条，缺 JD ${summary.missingDescription} 条）`,
    `- 样本来源：采集 ${summary.origins?.capture ?? 0} · 导入 ${summary.origins?.import ?? 0} · 历史存量 ${summary.origins?.legacy ?? 0}`
  ]
  if (summary.firstSeenFrom && summary.firstSeenTo) {
    lines.push(`- 首次入库时间：${summary.firstSeenFrom} 至 ${summary.firstSeenTo}（日期未知 ${summary.unknownFirstSeen ?? 0} 条）`)
  }
  if (companyFilter) {
    lines.push(`- 公司过滤：${companyFilter}（公司名子串匹配，不区分大小写）`)
  }
  lines.push(
    '',
    '## 市场分布',
    '',
    `- 薪资统计：${formatSalaryStatsLine(summary.salaryStats)}`,
    `- 薪资区间：${formatItems(summary.salaryRanges, top)}`,
    `- 经验要求：${formatItems(summary.experience, top)}`,
    `- 学历要求：${formatItems(summary.degrees, top)}`,
    `- 地区分布：${formatItems(summary.districts, top)}`,
    `- 高频公司：${formatItems(summary.companies, top)}`,
    `- 公司规模：${formatItems(summary.companyScales, top)}`,
    `- 融资阶段：${formatItems(summary.companyStages, top)}`,
    `- 所属行业：${formatItems(summary.companyIndustries, top)}`,
    `- 招聘者活跃：${formatItems(summary.bossActiveStatuses, top)}`,
    '',
    '## 技能与 JD 高频词',
    '',
    `- JD 技能提及：${formatItems(summary.skills, top)}`,
    ...(summary.importedSkills?.length ? [`- 导入技能标签：${formatItems(summary.importedSkills, top)}`] : []),
    `- JD 高频词：${formatItems(summary.terms, top)}`,
    '',
    '> 说明：统计仅反映本机当前保存的样本（不代表平台全市场）；词语提及次数按岗位去重，不代表必需或熟练程度。'
  )
  return lines.join('\n')
}

export function buildJobOptimizationPrompt(summary, context = {}) {
  const keyword = String(context.keyword || '').trim() || '当前筛选岗位'
  const city = String(context.city || '').trim()
  const companyFilter = String(context.companyFilter || '').trim()
  const scopeTitle = city ? `${keyword} @ ${city}` : keyword
  const skillContext = dedupeNames([
    (summary.skills || []).slice(0, 12),
    (summary.importedSkills || []).slice(0, 12),
    (summary.terms || []).slice(0, 12)
  ], 24)
  const lines = [
    '请基于下面的 BOSS 直聘岗位样本摘要，帮我优化求职材料和面试准备。',
    '',
    `岗位样本范围: ${scopeTitle}`,
    `样本规模: 共 ${summary.sampledJobs} 条唯一岗位（总筛选 ${summary.totalJobs} 条），含 JD ${summary.withDescription} 条`
  ]
  if (companyFilter) {
    lines.push(`公司范围: ${companyFilter}（公司名子串匹配，仅统计这些公司的岗位）`)
  }
  lines.push(
    `薪资统计: ${formatSalaryStatsLine(summary.salaryStats)}`,
    `常见薪资区间: ${formatItems(summary.salaryRanges, 6)}`,
    `主流经验要求: ${formatItems(summary.experience, 5)}`,
    `主流学历要求: ${formatItems(summary.degrees, 5)}`,
    `岗位集中地区: ${formatItems(summary.districts, 6)}`,
    `高频招聘公司: ${formatItems(summary.companies, 8)}`,
    ...(summary.companyScales?.length ? [`公司规模分布: ${formatItems(summary.companyScales, 5)}`] : []),
    ...(summary.companyStages?.length ? [`融资阶段分布: ${formatItems(summary.companyStages, 5)}`] : []),
    ...(summary.bossActiveStatuses?.length ? [`招聘者活跃分布: ${formatItems(summary.bossActiveStatuses, 5)}`] : []),
    `高频技能/关键词: ${skillContext.length ? skillContext.join(', ') : '暂无'}`,
    '',
    '请输出：',
    '1. 简历技能关键词补齐建议（区分核心高频与加分项）',
    '2. 项目经历和工作经历的改写方向（对照高频 JD 关键词给出可落地的量化表达思路）',
    '3. 面试准备清单（按出现频次排优先级）',
    '4. 投递时需要重点核对或避开的岗位特征',
    '',
    '要求：不要虚构经历，只把真实经历改写得更贴近这些岗位；所有结论必须引用上面的样本统计依据，不要把抽样结果当成全市场绝对标准。'
  )
  return lines.join('\n')
}
