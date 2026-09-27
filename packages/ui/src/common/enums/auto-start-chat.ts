/**
 * UI 层运行状态 / 内容来源等枚举。
 *
 * 曾经这里还有一个 `AUTO_CHAT_ERROR_EXIT_CODE`（先是数字码双向映射，P8 后改成字符串
 * 常量）。它已被删除：全仓**零消费方**——退出原因现在一律走
 * `@geekgeekrun/protocol` 的 `EXIT_REASON`，界面侧直接读 `reason.code`
 * （见 RunningOverlay）。
 */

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
