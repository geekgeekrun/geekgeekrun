/** 可由守护进程代为派生的助手界面模式 */
export declare const UI_ASSISTANT_MODES: readonly [
  'messageBox',
  'cookieAssistant',
  'browserAssistant',
  'llmConfig',
  'resumeEditor',
  'readNoReplyReminderLlmMock'
]

export type UiAssistantMode = (typeof UI_ASSISTANT_MODES)[number]

/** 是否为合法的助手界面模式 */
export declare function isUiAssistantMode(mode: unknown): mode is UiAssistantMode
