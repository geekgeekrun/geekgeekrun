import { parseLlmJson } from './llm-json.mjs'

/**
 * 简历文件导入：Prompt 构造与模型输出规范化。
 *
 * 运行在用户自己的模型配置上（不经过 Claude），所以这里是固定 Prompt + 结构化
 * 输出校验，而不是 Skill。核心约束：只依据文件内容、缺失留空、不得编造，
 * 多个文件合并为同一份简历。
 */

export const RESUME_IMPORT_MAX_TOKENS = 8192
export const RESUME_IMPORT_TEMPERATURE = 0.1
export const RESUME_IMPORT_MAX_ATTEMPTS = 3

export const RESUME_IMPORT_SYSTEM_TEXT = [
  '你是简历结构化解析器。用户会给你一份简历的一个文件（文本或图片）。',
  '',
  '任务：解析这一个文件，输出一份严格 JSON。',
  '',
  '规则：',
  '1. 只输出 JSON 对象本身，不要 Markdown 代码块、不要解释。',
  '2. 只依据输入内容，不得编造、补全或推断未写明的信息；无法从文件中识别简历内容时，所有字段留空。',
  '3. 输入里没有的字段一律留空：字符串用 ""，数组用 []。',
  '4. 只解析这一个文件，不要把它当成多份简历拼接。',
  '5. 日期格式：生日、参加工作时间、工作/项目起止优先为 "YYYY-MM"；只能确定年份时写 "YYYY"，不得臆造月份；完全无法确定时留 ""。教育起止统一为 "YYYY"。',
  '6. 期望薪资只取明确写出的数值（单位 k/月）；区间写成 ["下限","上限"]，只有一边时另一边为 ""。',
  '7. 所有长文本字段输出纯文本：保留换行与 "- " 列表记号，不得输出 HTML 或 Markdown 代码块。',
  '8. 不要改写原文的实质内容；可以删去纯格式符号，但保留原始措辞与数字。',
  '',
  '输出结构（字段名必须完全一致）：',
  '{"name":"","birthday":"","expectJob":"","expectCity":"","expectSalary":["",""],"workYearDesc":"","workStartYearMon":"","email":"","phone":"","gender":"","wechat":"","hometown":"","politicalStatus":"","userDescription":"","geekWorkExpList":[{"company":"","positionName":"","startYearMon":"","endYearMon":"","performance":"","workDescription":""}],"geekProjExpList":[{"name":"","startYearMon":"","endYearMon":"","roleName":"","projectDescription":"","performance":""}],"educationList":[{"school":"","degree":"","startYear":"","endYear":"","major":"","inSchoolDescription":""}]}'
].join('\n')

/**
 * @param {{ texts?: Array<{name: string, text: string}>, imageUrls?: string[] }} input
 * @returns {Array<{role: string, content: string | Array<Record<string, unknown>>}>}
 */
export function buildResumeImportMessages({ texts = [], imageUrls = [] } = {}) {
  const intro = '下面是简历文件，请解析为一份结构化简历。'
  const textBlocks = (texts ?? [])
    .filter((item) => typeof item?.text === 'string' && item.text.trim())
    .map((item) => `【文件：${item.name}】\n${item.text.trim()}`)
  const textContent = [intro, ...textBlocks].join('\n\n')

  if (!imageUrls?.length) {
    return [
      { role: 'system', content: RESUME_IMPORT_SYSTEM_TEXT },
      { role: 'user', content: textContent }
    ]
  }

  return [
    { role: 'system', content: RESUME_IMPORT_SYSTEM_TEXT },
    {
      role: 'user',
      content: [
        { type: 'text', text: textContent },
        ...imageUrls.map((url) => ({ type: 'image_url', image_url: { url } }))
      ]
    }
  ]
}

const asText = (value) => (typeof value === 'string' ? stripHtml(value).trim() : '')

function stripHtml(value) {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
}

function normalizeDate(value) {
  const text = asText(value)
  const match = text.match(/^(\d{4})(?:[-/.年](\d{1,2}))?/)
  if (!match) return ''
  const year = match[1]
  const month = match[2] ? Number(match[2]) : null
  if (month && month >= 1 && month <= 12) return `${year}-${String(month).padStart(2, '0')}`
  return year
}

function normalizeYear(value) {
  const match = asText(value).match(/^(\d{4})/)
  return match ? match[1] : ''
}

function normalizeSalary(value) {
  const list = Array.isArray(value) ? value : []
  return [0, 1].map((index) => String(list[index] ?? '').replace(/\D/g, ''))
}

function toArray(value) {
  return Array.isArray(value) ? value : []
}

function normalizeWorkExpList(value) {
  return toArray(value)
    .map((item) => {
      const source = item && typeof item === 'object' ? item : {}
      return {
        company: asText(source.company),
        positionName: asText(source.positionName),
        startYearMon: normalizeDate(source.startYearMon),
        endYearMon: normalizeDate(source.endYearMon),
        performance: asText(source.performance),
        workDescription: asText(source.workDescription)
      }
    })
    .filter((item) => Object.values(item).some((field) => field))
}

function normalizeProjExpList(value) {
  return toArray(value)
    .map((item) => {
      const source = item && typeof item === 'object' ? item : {}
      return {
        name: asText(source.name),
        startYearMon: normalizeDate(source.startYearMon),
        endYearMon: normalizeDate(source.endYearMon),
        roleName: asText(source.roleName),
        projectDescription: asText(source.projectDescription),
        performance: asText(source.performance)
      }
    })
    .filter((item) => Object.values(item).some((field) => field))
}

function normalizeEducationList(value) {
  return toArray(value)
    .map((item) => {
      const source = item && typeof item === 'object' ? item : {}
      return {
        school: asText(source.school),
        degree: asText(source.degree),
        startYear: normalizeYear(source.startYear),
        endYear: normalizeYear(source.endYear),
        major: asText(source.major),
        inSchoolDescription: asText(source.inSchoolDescription)
      }
    })
    .filter((item) => Object.values(item).some((field) => field))
}

/**
 * 解析模型输出并规范化为简历内容（未知字段丢弃，缺失字段补空）。
 * @param {unknown} content 模型返回的字符串
 */
export function normalizeImportedResume(content) {
  let parsed
  try {
    parsed = parseLlmJson(content)
  } catch (err) {
    throw new Error(
      `INVALID_RESUME_JSON: ${err instanceof Error ? err.message : String(err)}`
    )
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('INVALID_RESUME_JSON')
  }
  const resume = {
    name: asText(parsed.name),
    birthday: normalizeDate(parsed.birthday),
    expectJob: asText(parsed.expectJob),
    expectCity: asText(parsed.expectCity),
    expectSalary: normalizeSalary(parsed.expectSalary),
    workYearDesc: asText(parsed.workYearDesc),
    workStartYearMon: normalizeDate(parsed.workStartYearMon),
    email: asText(parsed.email),
    phone: asText(parsed.phone),
    gender: asText(parsed.gender),
    wechat: asText(parsed.wechat),
    hometown: asText(parsed.hometown),
    politicalStatus: asText(parsed.politicalStatus),
    userDescription: asText(parsed.userDescription),
    geekWorkExpList: normalizeWorkExpList(parsed.geekWorkExpList),
    geekProjExpList: normalizeProjExpList(parsed.geekProjExpList),
    educationList: normalizeEducationList(parsed.educationList)
  }
  const hasAny =
    [
      resume.name,
      resume.birthday,
      resume.expectJob,
      resume.expectCity,
      resume.workYearDesc,
      resume.workStartYearMon,
      resume.email,
      resume.phone,
      resume.gender,
      resume.wechat,
      resume.hometown,
      resume.politicalStatus,
      resume.userDescription
    ].some(Boolean) ||
    resume.expectSalary.some(Boolean) ||
    resume.geekWorkExpList.length > 0 ||
    resume.geekProjExpList.length > 0 ||
    resume.educationList.length > 0
  if (!hasAny) throw new Error('EMPTY_RESUME')
  return resume
}
