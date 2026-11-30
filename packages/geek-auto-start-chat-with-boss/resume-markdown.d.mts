export interface ResumeMarkdownContent {
  [key: string]: unknown
  name?: string
  workYearDesc?: string
  workStartYearMon?: string
  expectJob?: string
  expectCity?: string
  expectSalary?: string[]
  birthday?: string
  email?: string
  phone?: string
  gender?: string
  wechat?: string
  hometown?: string
  politicalStatus?: string
  userDescription?: string
  geekWorkExpList?: unknown
  geekProjExpList?: unknown
  educationList?: unknown
}

export function formatResumeForLlm(content: unknown): string

export function formatResumeForExport(content: unknown): string

export function formatResumeJsonToMarkdown(resume: { content?: unknown } | null | undefined): string

export function formatResumeEntryToMarkdown(entry: { content?: unknown } | null | undefined): string

export function isResumeContentValid(content: unknown): boolean

export function formatResumesForLlm(entries: unknown): string
