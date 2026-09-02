/**
 * UI 层运行状态 / 内容来源等枚举。
 *
 * 注意：AUTO_CHAT_ERROR_EXIT_CODE 原来是**旧数字码**的双向映射（由
 * `buildLegacyExitCodeEnum()` 派生），P8 已删 legacy 层后改成纯
 * **字符串 code** 枚举。数字码 81/82/... 不再出现。
 */

/**
 * 退出原因 code 枚举（字符串值，与 @geekgeekrun/protocol 的 EXIT_REASON.code 对齐）。
 *
 * 此前为了兼容旧代码，这个对象里存的是**数字码**（81/82/...），并带有反向键（[81] -> 'COOKIE_INVALID'）。
 * 现在 daemon 退出原因已全部是字符串 code，且 UI 渲染层也按字符串处理，
 * 这里统一成字符串值——消费方把 AUTO_CHAT_ERROR_EXIT_CODE[数字] 的用法改成
 * AUTO_CHAT_ERROR_EXIT_CODE[code 字符串] 或直接用 EXIT_REASON 即可。
 */
export const AUTO_CHAT_ERROR_EXIT_CODE = Object.freeze({
  NORMAL: 'NORMAL',
  COOKIE_INVALID: 'COOKIE_INVALID',
  LOGIN_STATUS_INVALID: 'LOGIN_STATUS_INVALID',
  ERR_INTERNET_DISCONNECTED: 'ERR_INTERNET_DISCONNECTED',
  ACCESS_IS_DENIED: 'ACCESS_IS_DENIED',
  BROWSER_NOT_FOUND: 'BROWSER_NOT_FOUND',
  LLM_UNAVAILABLE: 'LLM_UNAVAILABLE',
  UNREPORTED_CRASH: 'UNREPORTED_CRASH',
  USER_STOPPED: 'USER_STOPPED',
  USER_REFUSED_CONTINUE: 'USER_REFUSED_CONTINUE'
})

export enum RECHAT_CONTENT_SOURCE {
  LOOK_FORWARD_EMOTION = 1,
  GEMINI_WITH_CHAT_CONTEXT = 2
}

export enum RECHAT_LLM_FALLBACK {
  SEND_LOOK_FORWARD_EMOTION = 1,
  EXIT_REMINDER_PROGRAM = 2
}

export enum OPEN_CONTENT_SOURCE {
  CONSTANT_CONTENT = 1,
  GEMINI_WITH_CHAT_CONTEXT = 2
}

// export enum OPEN_LLM_FALLBACK {
//   SEND_CONSTANT_CONTENT = 1,
//   EXIT_REMINDER_PROGRAM = 2
// }

export enum RUNNING_STATUS_ENUM {
  RUNNING = 0,
  NORMAL_EXITED = 1,
  ERROR_EXITED = 2
}
