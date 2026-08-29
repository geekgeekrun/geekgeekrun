import fs from 'node:fs'
import path from 'node:path'
import { getRuntimeFolderPath } from './runtime-dir.mjs'

/**
 * 退出前把原因上报给守护进程。
 *
 * 走 HTTP 而不是事件通道，因为这里**需要确认送达**：任务要知道「这条说明已经被
 * 记下了」才能安全退出。
 *
 * 但确认**绝不能**变成阻塞：守护进程可能已经死了、端口可能已经关了。无限等待会把
 * 一个本该结束的进程永久挂住——那比丢失一条退出原因糟糕得多。因此一律带超时，
 * 超时就直接退出，由守护进程那边合成「未上报的崩溃」。
 *
 * 本模块暂放在 utils：它需要同时被 TypeScript 的 worker 与 `.mjs` 的 CLI 引用，
 * 而 `@geekgeekrun/protocol` 是纯定义包（零依赖、无行为），不该放这种带 I/O 的东西。
 * P4 引入 client-sdk 之后，它应当搬过去。
 */

const DEFAULT_TIMEOUT_MS = 3000

/** 父子进程之间上报退出原因的消息类型（纯 CLI 链路用） */
export const IPC_EXIT_REPORT_TYPE = 'ggr:exit-report'

/** 父进程据此声明「我在听 IPC 上的退出原因」。不设则一律走 HTTP。 */
export const IPC_EXIT_REPORT_ENV = 'GEEKGEEKRUND_EXIT_REPORT_VIA_IPC'

function readLockFile() {
  try {
    const lockPath = path.join(getRuntimeFolderPath(), 'run', 'daemon.lock')
    return JSON.parse(fs.readFileSync(lockPath, 'utf-8'))
  } catch {
    return null
  }
}

/**
 * @param {object} params
 * @param {string} params.code                退出原因的字符串 code
 * @param {string} [params.message]           面向用户的说明
 * @param {Record<string, unknown>} [params.detail]  结构化上下文（不要拼成字符串）
 * @param {number} [params.timeoutMs]
 * @returns {Promise<boolean>} 是否确认送达。失败一律返回 false，**绝不抛出**
 */
export async function reportExitReason({
  code,
  message,
  detail,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  if (!code) {
    return false
  }

  // 纯 CLI 链路（daemon-main.mjs 守 main.mjs）**没有** HTTP 服务——那是 UI 侧
  // 拉起的。但这对父子本来就有一条 IPC 通道，走它即可。
  //
  // 不加这条的后果很具体：终态失败（如登录状态无效）在 CLI 下会变成「以 1 退出 →
  // 守护看到未知码 → 重启」的无限循环，而此前它是终态、不重启。
  //
  // 走不走 IPC 由**父进程显式声明**，而不是靠「碰巧有没有 IPC 通道」来推断：
  // 有 IPC 通道的场景比想象中多（vitest 的 worker 就有），照着推断会让上报悄悄
  // 发到一个没人在听的地方。
  if (process.env[IPC_EXIT_REPORT_ENV] === '1' && typeof process.send === 'function') {
    try {
      process.send({ type: IPC_EXIT_REPORT_TYPE, code, message, detail, at: Date.now() })
      return true
    } catch {
      // IPC 已断开，继续尝试 HTTP
    }
  }

  const taskId = process.env.GEEKGEEKRUND_TASK_ID
  if (!taskId) {
    return false
  }
  const lock = readLockFile()
  if (!lock?.port || !lock?.token) {
    return false
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(
      `http://127.0.0.1:${lock.port}/api/tasks/${encodeURIComponent(taskId)}/exit-report`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${lock.token}`
        },
        body: JSON.stringify({ code, message, detail, at: Date.now() }),
        signal: controller.signal
      }
    )
    return res.ok
  } catch {
    // 守护进程不可达、超时、端口已关——都不是任务该纠结的事
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 上报原因后以**统一退出码**结束：成功 0、失败 1。
 *
 * 退出码从此只表达成败，不再承载原因——那正是本阶段要做的事。
 *
 * @param {string} code
 * @param {object} [options]
 * @param {boolean} [options.ok]     是否算成功退出（默认按失败处理）
 * @param {string} [options.message]
 * @param {Record<string, unknown>} [options.detail]
 * @param {(code: number) => void} [options.exit]  覆盖退出方式（Electron 下传 app.exit）
 */
export async function exitWithReason(code, { ok = false, message, detail, exit } = {}) {
  await reportExitReason({ code, message, detail })
  const doExit = exit ?? ((n) => process.exit(n))
  doExit(ok ? 0 : 1)
}
