import { sendToDaemon } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import { HEARTBEAT_INTERVAL_MS } from '@geekgeekrun/protocol/task-liveness.mjs'

/**
 * 任务心跳。
 *
 * 守护进程此前没有任何任务存活性判定——进程还在就一直算 running。
 * 实测的那次（2026-10-02）：电脑休眠后 worker 卡在 Puppeteer 的 120s 超时上反复抛
 * **未处理的 promise 拒绝**，进程不退，于是长期占住任务名，后续所有启动都被判为
 * 「已在运行」。
 *
 * 心跳跑在事件循环上：进程彻底卡死（事件循环被阻塞）与「进程还在但干不动活」
 * 两种情形它都发不出来，而这两种恰好都是该回收的。
 */

/** 本进程是不是守护进程派生的任务——`GEEKGEEKRUND_WORKER_ID` 由守护进程注入 */
export function getWorkerIdFromEnv(): string | undefined {
  const id = process.env.GEEKGEEKRUND_WORKER_ID
  return typeof id === 'string' && id !== '' ? id : undefined
}

export interface WorkerHeartbeatOptions {
  intervalMs?: number
  /** 便于测试注入 */
  send?: typeof sendToDaemon
  workerId?: string
}

/**
 * 若本进程是守护进程派生的任务，就开始周期上报心跳。
 *
 * @returns 停止函数；非任务进程返回 null（调用方无需判断）
 */
export function startWorkerHeartbeat(opts: WorkerHeartbeatOptions = {}): (() => void) | null {
  const workerId = opts.workerId ?? getWorkerIdFromEnv()
  if (!workerId) {
    return null
  }
  const send = opts.send ?? sendToDaemon
  const intervalMs = opts.intervalMs ?? HEARTBEAT_INTERVAL_MS

  const beat = async (): Promise<void> => {
    try {
      await send({ type: 'worker-heartbeat', workerId }, { needCallback: false, timeout: 5_000 })
    } catch {
      // 心跳发不出去**不能**把任务带崩。守护进程那侧自有判定：
      // 真的联系不上，超时后它会回收这个任务。
    }
  }

  void beat()
  const timer = setInterval(() => void beat(), intervalMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
