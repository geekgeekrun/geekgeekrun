import { buildLegacyExitCodeEnum } from '@geekgeekrun/protocol/exit-reasons.mjs'

/**
 * 名 -> 码 且 码 -> 名 的双向映射，形状与迁移前的 `enum` 一致。
 *
 * 自 P0 起由 @geekgeekrun/protocol 的退出原因注册表派生，与 CLI 侧共用同一份
 * 定义——此前两处各自手写、靠人工同步。取值与调用方式均不变。
 *
 * 这里不再用 `enum` 关键字：数字枚举的计算成员要求初始化器类型为 `number`，
 * 而在 `moduleResolution: "node"` 下从 `.mjs` 导入的值可能解析为 `any`；即便
 * 通过编译，`enum` 的字面量类型也已退化，保留关键字只剩形式意义。全仓对本枚举
 * 的引用均在值位置（无一处当类型用），故不受影响。
 */
type LegacyExitCodeEnum = {
  readonly NORMAL: number
  readonly COOKIE_INVALID: number
  readonly LOGIN_STATUS_INVALID: number
  readonly ERR_INTERNET_DISCONNECTED: number
  readonly ACCESS_IS_DENIED: number
  readonly PUPPETEER_IS_NOT_EXECUTABLE: number
  readonly LLM_UNAVAILABLE: number
  /** 数字码反查名，如 `AUTO_CHAT_ERROR_EXIT_CODE[81] === 'COOKIE_INVALID'` */
  readonly [legacyExitCode: number]: string
}

export const AUTO_CHAT_ERROR_EXIT_CODE =
  buildLegacyExitCodeEnum() as unknown as LegacyExitCodeEnum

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
