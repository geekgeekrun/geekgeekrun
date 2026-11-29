export const RESUME_FIELD_EDIT_ACTIONS: readonly string[]

export const RESUME_FIELD_EDIT_ACTION_LABELS: Readonly<Record<string, string>>

export const RESUME_FIELD_EDIT_CONTEXT_KEYS: readonly string[]

export const RESUME_FIELD_EDIT_SYSTEM_TEXT: string

export interface ResumeFieldEditMessagesInput {
  action: string
  fieldLabel: string
  text: string
  instruction?: string
  context?: Record<string, string>
}

export function buildFieldEditMessages(input: ResumeFieldEditMessagesInput): Array<{
  role: 'system' | 'user'
  content: string
}>

export function normalizeFieldEditResult(content: unknown): string
