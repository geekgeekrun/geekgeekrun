export const RESUME_IMPORT_MAX_TOKENS: number
export const RESUME_IMPORT_TEMPERATURE: number
export const RESUME_IMPORT_MAX_ATTEMPTS: number
export const RESUME_IMPORT_SYSTEM_TEXT: string

export interface ResumeImportTextInput {
  name: string
  text: string
}

export function buildResumeImportMessages(input?: {
  texts?: ResumeImportTextInput[]
  imageUrls?: string[]
}): Array<{ role: 'system' | 'user'; content: string | Array<Record<string, unknown>> }>

export interface ImportedResumeContent {
  name: string
  birthday: string
  expectJob: string
  expectCity: string
  expectSalary: [string, string]
  workYearDesc: string
  workStartYearMon: string
  email: string
  phone: string
  gender: string
  wechat: string
  hometown: string
  politicalStatus: string
  userDescription: string
  geekWorkExpList: Array<Record<string, string>>
  geekProjExpList: Array<Record<string, string>>
  educationList: Array<Record<string, string>>
}

export function normalizeImportedResume(content: unknown): ImportedResumeContent
