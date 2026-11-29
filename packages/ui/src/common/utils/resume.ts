import {
  formatResumeEntryToMarkdown as formatResumeEntryToMarkdownImpl,
  formatResumeForExport as formatResumeForExportImpl,
  formatResumeForLlm as formatResumeForLlmImpl,
  formatResumeJsonToMarkdown as formatResumeJsonToMarkdownImpl,
  formatResumesForLlm as formatResumesForLlmImpl
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-markdown.mjs'

export interface ResumeEducationItem {
  school: string
  degree: string
  startYear: string
  endYear: string
  major: string
  inSchoolDescription: string
}

export interface ResumeContent {
  name: string
  workYearDesc: string
  expectJob: string
  userDescription: string
  geekWorkExpList: Array<{
    company: string
    positionName: string
    startYearMon: string | null
    endYearMon: string | null
    performance: string
    workDescription: string
  }>
  geekProjExpList: Array<{
    name: string
    startYearMon: string
    endYearMon: string
    roleName: string
    projectDescription: string
    performance: string
  }>
  expectSalary: [string, string]
  /** 以下为 BOSS 直聘简历字段；历史简历缺失时读为空串/空数组 */
  birthday?: string
  expectCity?: string
  email?: string
  phone?: string
  workStartYearMon?: string
  gender?: string
  wechat?: string
  hometown?: string
  politicalStatus?: string
  educationList?: ResumeEducationItem[]
}

export interface ResumeImportMeta {
  fileNames: string[]
  parsedAt: number
  model: string
}

export type ResumeSource = 'manual' | 'import'

export interface ResumeEntry {
  schemaVersion: number
  id: string
  /** 侧栏别名，同时镜像到 name 供旧版本读取 */
  alias: string
  name: string
  /** 是否参与 AI 匹配筛选与已读不回生成；缺省视为 true */
  enabled: boolean
  content: ResumeContent
  createdAt: number
  updatedAt: number
  source: ResumeSource
  importMeta?: ResumeImportMeta
}

/** 简历库条目上限；新增与导入超出时拒绝 */
export const MAX_RESUME_COUNT = 20
/** 别名长度上限 */
export const MAX_RESUME_ALIAS_LENGTH = 30
export const DEFAULT_RESUME_ALIAS = '简历1'

const asString = (value: unknown): string => (typeof value === 'string' ? value : '')

const asTimestamp = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : 0
}

const asSalaryText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function normalizeSalary(value: unknown): [string, string] {
  if (!Array.isArray(value)) return ['', '']
  return [asSalaryText(value[0]), asSalaryText(value[1])]
}

function normalizeWorkExp(raw: unknown) {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    company: asString(source.company),
    positionName: asString(source.positionName),
    startYearMon: asString(source.startYearMon),
    endYearMon: asString(source.endYearMon),
    performance: asString(source.performance),
    workDescription: asString(source.workDescription)
  }
}

function normalizeProjExp(raw: unknown) {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    name: asString(source.name),
    startYearMon: asString(source.startYearMon),
    endYearMon: asString(source.endYearMon),
    roleName: asString(source.roleName),
    projectDescription: asString(source.projectDescription),
    performance: asString(source.performance)
  }
}

function normalizeEducation(raw: unknown): ResumeEducationItem {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    school: asString(source.school),
    degree: asString(source.degree),
    startYear: asString(source.startYear),
    endYear: asString(source.endYear),
    major: asString(source.major),
    inSchoolDescription: asString(source.inSchoolDescription)
  }
}

/**
 * 把任意来源的简历内容补成完整结构。
 *
 * 新字段全部可选；旧简历缺少时补空串/空数组。未知键按原样保留，
 * 保证编辑器不认识的字段（例如未来新增的）不会在保存时被丢掉。
 */
export function normalizeResumeContent(raw: unknown): ResumeContent {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const workList = Array.isArray(source.geekWorkExpList) ? source.geekWorkExpList : []
  const projList = Array.isArray(source.geekProjExpList) ? source.geekProjExpList : []
  const educationList = Array.isArray(source.educationList) ? source.educationList : []
  return {
    ...source,
    name: asString(source.name),
    workYearDesc: asString(source.workYearDesc),
    expectJob: asString(source.expectJob),
    userDescription: asString(source.userDescription),
    expectSalary: normalizeSalary(source.expectSalary),
    geekWorkExpList: workList.map(normalizeWorkExp),
    geekProjExpList: projList.map(normalizeProjExp),
    birthday: asString(source.birthday),
    expectCity: asString(source.expectCity),
    email: asString(source.email),
    phone: asString(source.phone),
    workStartYearMon: asString(source.workStartYearMon),
    gender: asString(source.gender),
    wechat: asString(source.wechat),
    hometown: asString(source.hometown),
    politicalStatus: asString(source.politicalStatus),
    educationList: educationList.map(normalizeEducation)
  } as ResumeContent
}

function normalizeImportMeta(raw: unknown): ResumeImportMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Record<string, unknown>
  return {
    fileNames: Array.isArray(source.fileNames)
      ? source.fileNames.map((name) => asString(name)).filter(Boolean)
      : [],
    parsedAt: asTimestamp(source.parsedAt),
    model: asString(source.model)
  }
}

/**
 * 把历史单条格式 `[{ name, updateTime, content }]` 与新的条目格式统一成 `ResumeEntry`。
 *
 * 历史条目没有 id / alias：id 按位置派生（稳定），alias 依次回退
 * `alias → name → content.name → 简历N`。
 */
export function normalizeResumeEntry(raw: unknown, index: number): ResumeEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>
  const hasContent = source.content && typeof source.content === 'object'
  const looksLikeContent =
    Object.hasOwn(source, 'geekWorkExpList') || Object.hasOwn(source, 'geekProjExpList')
  if (!hasContent && !looksLikeContent) return null
  const content = normalizeResumeContent(hasContent ? source.content : source)
  const alias =
    asString(source.alias).trim() ||
    asString(source.name).trim() ||
    content.name.trim() ||
    (index === 0 ? DEFAULT_RESUME_ALIAS : `简历${index + 1}`)
  const createdAt = asTimestamp(source.createdAt ?? source.updateTime)
  const updatedAt = asTimestamp(source.updatedAt ?? source.updateTime ?? createdAt)
  const importMeta = normalizeImportMeta(source.importMeta)
  return {
    schemaVersion: 2,
    id: asString(source.id).trim() || `legacy-${index}`,
    alias,
    name: alias,
    enabled: source.enabled !== false,
    content,
    createdAt,
    updatedAt,
    source: source.source === 'import' ? 'import' : 'manual',
    ...(importMeta ? { importMeta } : {})
  }
}

export function normalizeResumeFile(raw: unknown): ResumeEntry[] {
  const list = Array.isArray(raw) ? raw : []
  const entries: ResumeEntry[] = []
  list.forEach((item, index) => {
    const entry = normalizeResumeEntry(item, index)
    if (entry) entries.push(entry)
  })
  return entries
}

/** 参与匹配/生成的全部启用简历（enabled 缺省视为 true） */
export function pickEnabledResumes(
  entries: ResumeEntry[] | null | undefined
): ResumeEntry[] {
  return (Array.isArray(entries) ? entries : []).filter((entry) => entry?.enabled !== false)
}

/** 至少一份启用简历通过基础有效性判定 */
export function hasValidEnabledResume(
  entries: ResumeEntry[] | null | undefined
): boolean {
  return pickEnabledResumes(entries).some((entry) => Boolean(checkIsResumeContentValid(entry)))
}

export function removeResumeEntry(entries: ResumeEntry[], id: string): ResumeEntry[] {
  if (!Array.isArray(entries)) return []
  return entries.filter((entry) => entry.id !== id)
}

export function createResumeId(prefix = 'rs_'): string {
  // 主进程与渲染层共用：不直接 import node:crypto（渲染层没有），用 webcrypto 兜底
  const webCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (typeof webCrypto?.randomUUID === 'function') return `${prefix}${webCrypto.randomUUID()}`
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

export function createResumeEntry(
  input: {
    alias?: string
    content?: unknown
    enabled?: boolean
    source?: ResumeSource
    importMeta?: ResumeImportMeta
  } = {}
): ResumeEntry {
  const now = Date.now()
  const alias = asString(input.alias).trim() || DEFAULT_RESUME_ALIAS
  return {
    schemaVersion: 2,
    id: createResumeId(),
    alias,
    name: alias,
    enabled: input.enabled !== false,
    content: normalizeResumeContent(input.content),
    createdAt: now,
    updatedAt: now,
    source: input.source === 'import' ? 'import' : 'manual',
    ...(input.importMeta ? { importMeta: input.importMeta } : {})
  }
}

/**
 * Markdown 投影的唯一实现在 worker 包里（自动开聊核心也要用）。
 * 这里保留带类型的薄包装，现有调用方无需改动。
 */
export function formatResumeForLlm(content: ResumeContent | null | undefined): string {
  return formatResumeForLlmImpl(content)
}

export function formatResumeForExport(content: ResumeContent | null | undefined): string {
  return formatResumeForExportImpl(content)
}

/** 兼容旧调用：入参是 `{ content }` 条目形状 */
export function formatResumeJsonToMarkdown(resume: { content?: ResumeContent } | null | undefined) {
  return formatResumeJsonToMarkdownImpl(resume)
}

export function formatResumeEntryToMarkdown(entry: ResumeEntry | null | undefined): string {
  return formatResumeEntryToMarkdownImpl(entry)
}

/** 所有启用简历的 LLM 投影（按 `# 简历：别名` 分节） */
export function formatResumesForLlm(entries: ResumeEntry[] | null | undefined): string {
  return formatResumesForLlmImpl(entries)
}


export function checkIsResumeContentValid(
  resumeItem: { content?: ResumeContent } | null | undefined
) {
  return (
    !!resumeItem?.content &&
    resumeItem.content.geekProjExpList?.[0]?.name?.trim() &&
    resumeItem.content.geekWorkExpList?.[0]?.company?.trim()
  )
}

export function resumeContentEnoughDetect(
  resumeItem: { content?: ResumeContent } | null | undefined
) {
  return resumeItem?.content && formatResumeForLlm(resumeItem.content)?.length > 800
}
