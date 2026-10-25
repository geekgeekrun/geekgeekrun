/**
 * 允许由 MCP 启动的 worker —— 只列**用户任务**，不列内部辅助进程。
 *
 * 为什么需要白名单：
 *   `POST /api/tasks` 接受 `command` / `args`，本质上是「以当前用户身份起任意进程」。
 *   界面链路（`runCommon`）用它派生自己的 Electron 入口，这是可信调用方；
 *   但 MCP 是面向 Agent 的接口，规范要求「MUST NOT 提供任意命令执行一类的逃生舱」。
 *   所以 MCP 不再转发 command/args，而是只报一个 worker 名，由守护进程用
 *   `resolveKnownWorkerLaunch()` 自己拼出「Electron + 入口参数 + --mode」。
 *
 * 新增一个可被 Agent 启动的任务，必须同时加进这里，否则守护进程会 400。
 */
export const KNOWN_WORKER_MODES = Object.freeze([
  'geekAutoStartWithBossMain',
  'readNoReplyAutoReminderMain'
])

/**
 * @param {unknown} mode
 * @returns {boolean}
 */
export function isKnownWorkerMode(mode) {
  return typeof mode === 'string' && KNOWN_WORKER_MODES.includes(mode)
}
