import { readDaemonEndpoint } from './daemon-endpoint.js'

export interface UiRequestParams {
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  message: string
  detail?: string
  buttons?: string[]
  /** 第一个按钮上的倒计时（ms），到点自动选它。见 messageBox 的 `MessageBoxParams` */
  autoSelectMs?: number
}

/**
 * 通过守护进程代为派生一个 Electron UI 子进程来执行 UI 请求（如弹消息框）。
 *
 * 这是 P5 standalone-assistant-modes 的核心桥梁：worker 不再自己 import
 * { dialog } from 'electron'，而是让 daemon 代为 spawn 一个独立 UI 进程。
 *
 * 设计要点：
 * - 每次现读锁文件（readDaemonEndpoint）——daemon 重启后端口/令牌会变
 * - 用原生 fetch（Node 18+ / Electron 都有），不需要额外依赖
 * - HTTP 请求挂起直到 UI 子进程退出（daemon 端的 UiRequestsService 负责 spawn + 等待）
 * - 失败时抛出，由调用方决定 fallback（目前 worker 都是直接退出）
 */
export async function requestUi(
  mode: string,
  params?: Record<string, unknown>,
  ownerTaskId?: string,
  timeoutMs?: number
): Promise<{ exitCode: number | null; signal: string | null; timedOut: boolean }> {
  const endpoint = readDaemonEndpoint()
  if (!endpoint) {
    throw new Error('[requestUi] 守护进程未启动，无法派生 UI')
  }

  // 24h 上限兜底：daemon 不设固定超时（双向孤儿处置收敛），
  // 但客户端不能无限挂着——daemon 被 kill -9 时 TCP 可能不立即断开，
  // 纯靠 OS keepalive（默认 2h 间隔）等不及。
  const SIGNAL_TIMEOUT_MS = 24 * 60 * 60 * 1000

  const resp = await fetch(`${endpoint.endpoint}/api/ui-requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${endpoint.token}`
    },
    // timeoutMs 为 undefined 时 JSON.stringify 会省略该字段，守护进程按「无上限」处理
    body: JSON.stringify({ mode, params, ownerTaskId, timeoutMs }),
    signal: AbortSignal.timeout(SIGNAL_TIMEOUT_MS)
  }).catch((err) => {
    if (err?.name === 'TimeoutError') {
      throw new Error(`[requestUi] 请求超时（${SIGNAL_TIMEOUT_MS / 3600_000}h 内未返回）`)
    }
    throw err
  })

  if (!resp.ok) {
    const text = await resp.text().catch(() => '')
    throw new Error(`[requestUi] HTTP ${resp.status}: ${text}`)
  }

  const body = (await resp.json()) as {
    ok: true
    exitCode: number | null
    signal: string | null
    timedOut?: boolean
  }
  return { exitCode: body.exitCode, signal: body.signal, timedOut: body.timedOut === true }
}

/**
 * 弹一个消息框，由守护进程代为派生 messageBox UI 子进程。
 *
 * 等价于原来的 `dialog.showMessageBox({ type, message, detail, buttons })`
 * 但：
 * - 不阻塞当前进程的事件循环（HTTP 请求挂起是正常的）
 * - 可在非 Electron 环境下运行（只要 daemon 活着）
 * - 自动纳入 P2 归属清理（owner 消失时 UI 子进程会被杀）
 */
export async function requestMessageBox(
  params: UiRequestParams,
  ownerTaskId?: string
): Promise<{ exitCode: number | null; signal: string | null }> {
  // E2E 里部分配置会弹阻塞式提示框，但 messageBox 是独立 UI 进程，
  // Playwright 无法直接点它。仅在显式设置测试环境变量时自动选第一个按钮。
  const e2eAutoSelectMs = Number(
    process.env.GEEKGEEKRUN_E2E_MESSAGE_BOX_AUTO_SELECT_MS
  )
  const resolvedParams: UiRequestParams = {
    ...params,
    ...(params.autoSelectMs == null && Number.isFinite(e2eAutoSelectMs) && e2eAutoSelectMs > 0
      ? { autoSelectMs: e2eAutoSelectMs }
      : {})
  }
  return requestUi('messageBox', resolvedParams as unknown as Record<string, unknown>, ownerTaskId)
}

/**
 * 拉起浏览器配置助手，由守护进程代为派生 browserAssistant UI 子进程。
 *
 * 等价于原来的 `configWithBrowserAssistant({ autoFind })` 就地建窗。
 * 返回 exitCode：0 = 用户保存成功，1 = 用户取消。
 */
/**
 * 「浏览器反复启动失败，还要继续吗？」的征询弹窗。
 *
 * 触发点：浏览器启动退避用尽（默认 3 次 / 15 秒）。调用方拿到答案后再决定
 * 是清零重来一轮，还是以 `USER_REFUSED_CONTINUE` 终态退出。
 *
 * 弹窗本身在独立 UI 进程里（`--mode=messageBox`），第一个按钮带倒计时，
 * 倒计时结束等价于选「继续运行」——它的时长就是下一次退避的等待。
 *
 * **问不到就按中止处理**：守护进程不可用时没有人能应答，
 * 不能替用户默认同意，否则又回到「无人值守地无限重试」。
 */
export async function confirmBrowserLaunchRetry(info: {
  attempts: number
  elapsedMs: number
  nextDelayMs: number
}): Promise<'continue' | 'abort'> {
  const seconds = Math.max(1, Math.round(info.elapsedMs / 1000))
  try {
    const { exitCode } = await requestMessageBox({
      type: 'warning',
      message: `浏览器进程在 ${seconds} 秒内重启了 ${info.attempts} 次，您的浏览器配置可能存在问题；是否继续运行？`,
      buttons: ['是的，继续运行', '中止执行'],
      autoSelectMs: info.nextDelayMs
    })
    // 按钮下标即退出码：0 = 继续（含倒计时默认），其余 = 中止
    return exitCode === 0 ? 'continue' : 'abort'
  } catch {
    return 'abort'
  }
}

export async function requestBrowserAssistant(
  params?: { autoFind?: boolean },
  ownerTaskId?: string
): Promise<{ exitCode: number | null; signal: string | null }> {
  return requestUi(
    'browserAssistant',
    (params ?? {}) as unknown as Record<string, unknown>,
    ownerTaskId
  )
}

/**
 * 拉起 Cookie 登录助手，由守护进程代为派生 cookieAssistant UI 子进程。
 *
 * 等价于原来的 `loginWithCookieAssistant()` 就地建窗。
 * 返回 exitCode：0 = 用户完成登录，1 = 用户取消；`timedOut` 为真表示
 * 到达了调用方给的等待上限、窗口被守护进程关闭——无人值守运行时，
 * 这与「用户取消」在业务上是同一结局。
 */
export async function requestCookieAssistant(
  ownerTaskId?: string,
  timeoutMs?: number
): Promise<{ exitCode: number | null; signal: string | null; timedOut: boolean }> {
  return requestUi('cookieAssistant', {}, ownerTaskId, timeoutMs)
}

/**
 * 拉起独立的大语言模型配置助手。
 *
 * 职位 Prompt 筛选启动前的配置检查用它：没配置就打开这个窗口，等用户保存/关闭后
 * 调用方重新读 `llm.json`。返回 exitCode 只表示窗口如何结束，不保证配置一定可用。
 */
export async function requestLlmConfig(
  ownerTaskId?: string
): Promise<{ exitCode: number | null; signal: string | null }> {
  return requestUi('llmConfig', {}, ownerTaskId)
}
