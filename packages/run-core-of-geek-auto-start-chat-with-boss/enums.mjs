import { buildLegacyExitCodeEnum } from '@geekgeekrun/protocol/exit-reasons.mjs'

/**
 * 退出码枚举（名 -> 码 且 码 -> 名 的双向映射）。
 *
 * 自 P0 起由 @geekgeekrun/protocol 的退出原因注册表派生，不再手写——此前 CLI
 * 与 UI 各维护一份、靠人工同步，两份还差着一个 LLM_UNAVAILABLE。
 *
 * 调用点（daemon-main.mjs / main.mjs）无需改动：结构与取值均与迁移前一致，
 * 唯一的变化是 CLI 侧补齐了 LLM_UNAVAILABLE=86。main.mjs 不产出该码，故
 * daemon-main.mjs 的重启决策不变；仅当未来 CLI 确实以 86 退出时，才会按
 * 「有意退出」透传而非重启。
 */
export const AUTO_CHAT_ERROR_EXIT_CODE = buildLegacyExitCodeEnum()
