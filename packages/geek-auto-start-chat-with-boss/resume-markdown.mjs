/**
 * 简历内容 → Markdown 投影。
 *
 * 放在 worker 包里是因为自动开聊核心（`index.mjs`）也要用它把默认简历拼进
 * AI 筛选 Prompt；UI 侧（common/utils/resume.ts）从这里复用同一实现，避免
 * 两份投影逻辑漂移。纯函数，无 Node/Electron 依赖。
 */

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '')

function kv(label, value) {
  const text = trimmed(value)
  return text ? `${label}\n${text}` : ''
}

function formatTimeRange(start, end) {
  const from = trimmed(start)
  const to = trimmed(end)
  if (from && to) return `${from} 至 ${to}`
  if (from) return `${from} 至今`
  if (to) return `至 ${to}`
  return ''
}

function formatWorkSection(content) {
  const items = (content.geekWorkExpList ?? [])
    .filter((item) => trimmed(item.company))
    .map((item) => {
      const info = [
        kv('职务', item.positionName),
        kv('任职时间', formatTimeRange(item.startYearMon, item.endYearMon)),
        kv('工作描述', item.workDescription),
        kv('工作业绩', item.performance)
      ].filter(Boolean)
      return [`## ${trimmed(item.company)}`, ...info].join('\n\n')
    })
  return items.length ? '# 工作经历\n' + items.join('\n\n') : ''
}

function formatProjectSection(content) {
  const items = (content.geekProjExpList ?? [])
    .filter((item) => trimmed(item.name))
    .map((item) => {
      const info = [
        kv('项目角色', item.roleName),
        kv('项目时间', formatTimeRange(item.startYearMon, item.endYearMon)),
        kv('项目描述', item.projectDescription),
        kv('项目业绩', item.performance)
      ].filter(Boolean)
      return [`## ${trimmed(item.name)}`, ...info].join('\n\n')
    })
  return items.length ? '# 项目经历\n' + items.join('\n\n') : ''
}

function formatEducationSection(content) {
  const items = (content.educationList ?? [])
    .filter((item) => trimmed(item.school))
    .map((item) => {
      const info = [
        kv('学历', item.degree),
        kv('专业', item.major),
        kv('就读时间', formatTimeRange(item.startYear, item.endYear)),
        kv('在校经历', item.inSchoolDescription)
      ].filter(Boolean)
      return [`## ${trimmed(item.school)}`, ...info].join('\n\n')
    })
  return items.length ? '# 教育经历\n' + items.join('\n\n') : ''
}

/**
 * 提交给大模型的简历投影。
 *
 * 只包含与职位匹配 / 内容生成相关的字段：联系方式、生日、性别、籍贯、
 * 政治面貌与期望城市/期望薪资刻意排除（见 design D17）。
 */
export function formatResumeForLlm(content) {
  if (!content || typeof content !== 'object') return ''
  const basicInfo = [
    kv('# 姓名', content.name),
    kv('# 工作年限', content.workYearDesc),
    kv('# 参加工作时间', content.workStartYearMon),
    kv('# 期望职位', content.expectJob),
    kv('# 个人优势', content.userDescription)
  ].filter(Boolean)
  return [
    basicInfo.join('\n\n'),
    formatWorkSection(content),
    formatProjectSection(content),
    formatEducationSection(content)
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** 未来简历导出用的投影：包含全部字段 */
export function formatResumeForExport(content) {
  if (!content || typeof content !== 'object') return ''
  const salary = (content.expectSalary ?? [])
    .map((item) => trimmed(item))
    .filter(Boolean)
    .join(' - ')
  const basicInfo = [
    kv('# 姓名', content.name),
    kv('# 生日', content.birthday),
    kv('# 期望职位', content.expectJob),
    kv('# 期望城市', content.expectCity),
    kv('# 期望薪资', salary),
    kv('# 工作年限', content.workYearDesc),
    kv('# 参加工作时间', content.workStartYearMon),
    kv('# 邮箱', content.email),
    kv('# 电话', content.phone),
    kv('# 性别', content.gender),
    kv('# 微信号', content.wechat),
    kv('# 籍贯', content.hometown),
    kv('# 政治面貌', content.politicalStatus),
    kv('# 个人优势', content.userDescription)
  ].filter(Boolean)
  return [
    basicInfo.join('\n\n'),
    formatWorkSection(content),
    formatProjectSection(content),
    formatEducationSection(content)
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** 兼容旧调用：入参是 `{ content }` 条目形状 */
export function formatResumeJsonToMarkdown(resume) {
  return formatResumeForLlm(resume?.content)
}

export function formatResumeEntryToMarkdown(entry) {
  return formatResumeForLlm(entry?.content)
}

/**
 * 把所有「启用」简历拼成模型输入。
 *
 * 每条用 `# 简历：别名` 分节；enabled 缺省视为 true（兼容旧文件）。
 */
export function isResumeContentValid(content) {
  return Boolean(
    content?.geekWorkExpList?.[0]?.company?.trim() &&
      content?.geekProjExpList?.[0]?.name?.trim()
  )
}

export function formatResumesForLlm(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry?.enabled !== false && isResumeContentValid(entry?.content))
    .map((entry) => {
      const markdown = formatResumeForLlm(entry?.content)
      if (!markdown) return ''
      const alias = String(entry?.alias ?? entry?.name ?? '').trim() || '未命名简历'
      return `# 简历：${alias}\n\n${markdown}`
    })
    .filter(Boolean)
    .join('\n\n')
}
