/**
 * 任务终态通知。
 *
 * worker 内的 `DingtalkPlugin` 只在运行期间推送「开聊成功」与「遇到错误」两类事件；
 * 任务**怎么结束的**没有通知。无人值守时这很致命——早上起来只知道「昨晚挂着的东西
 * 现在不在了」，分不清是跑完了、额度用完了还是崩了。
 *
 * 这里由守护进程在任务以**不可重启**原因结束时补一条通知。它是旁路信息：
 *
 * - 未配置 access token → 静默跳过（很多用户不用钉钉）；
 * - 发送失败或超时 → 只记日志。任务收尾 MUST NOT 因为通知失败而改变。
 *
 * 因此调用方一律 fire-and-forget，本模块返回的 Promise 永远 resolve。
 */
import {
  createTextMessage,
  requestDingtalkNotify
} from '@geekgeekrun/dingtalk-plugin/service.mjs'

/** 发送超时。通知是旁路，不值得让一次网络卡顿拖住收尾 */
export const TERMINAL_NOTIFY_TIMEOUT_MS = 5_000

export interface TerminalExitInfo {
  workerId: string
  taskId: string
  /** 退出原因 code，如 `LOGIN_STATUS_INVALID` */
  reasonCode: string
  /** 该原因面向用户的说明 */
  reasonMessage: string
  exitCode: number | null
  signal: string | null
  /** 该任务累计重启次数（只用于说明，不参与判定） */
  restartCount: number
}

export interface TerminalNotifierOptions {
  /** 读配置文件（守护进程侧就是 `ConfigService.get`） */
  readConfig: (name: string) => { data: unknown }
  /** 覆盖发送实现（单测注入） */
  send?: (token: string, body: string) => Promise<{ ok?: boolean; status?: number }>
  /** 覆盖日志（单测注入） */
  log?: (message: string) => void
  timeoutMs?: number
}

/** 组装通知正文。纯函数，便于单测断言内容 */
export function buildTerminalNoticeText(info: TerminalExitInfo): string {
  const how = info.signal ? `信号 ${info.signal}` : `退出码 ${info.exitCode ?? '无'}`
  return [
    '【geekgeekrun】任务已结束',
    `任务：${info.workerId}`,
    `原因：${info.reasonCode} —— ${info.reasonMessage}`,
    `结束方式：${how}`,
    `累计重启：${info.restartCount} 次`
  ].join('\n')
}

/**
 * 创建终态通知函数。返回的函数**不会抛错**——它把一切异常收成一行日志。
 */
export function createTerminalNotifier(
  options: TerminalNotifierOptions
): (info: TerminalExitInfo) => Promise<void> {
  const send = options.send ?? requestDingtalkNotify
  const log = options.log ?? ((message: string) => console.warn(message))
  const timeoutMs = options.timeoutMs ?? TERMINAL_NOTIFY_TIMEOUT_MS

  return async function notifyTerminalExit(info: TerminalExitInfo): Promise<void> {
    let token = ''
    try {
      const data = options.readConfig('dingtalk.json').data as
        | { groupRobotAccessToken?: unknown }
        | null
      if (typeof data?.groupRobotAccessToken === 'string') {
        token = data.groupRobotAccessToken.trim()
      }
    } catch (err) {
      log(`[terminal-notifier] 读取 dingtalk.json 失败，跳过通知：${(err as Error).message}`)
      return
    }

    if (!token) {
      // 未配置钉钉是正常状态，不是错误
      return
    }

    const body = JSON.stringify(createTextMessage(buildTerminalNoticeText(info)).dingtalkRequestBody)

    let timer: NodeJS.Timeout | null = null
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`发送超时（${timeoutMs}ms）`)), timeoutMs)
        timer.unref?.()
      })
      const response = await Promise.race([send(token, body), timeout])
      if (response && response.ok === false) {
        log(`[terminal-notifier] 钉钉返回非 2xx：${response.status ?? 'unknown'}`)
      }
    } catch (err) {
      log(`[terminal-notifier] 发送失败：${(err as Error).message}`)
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}
