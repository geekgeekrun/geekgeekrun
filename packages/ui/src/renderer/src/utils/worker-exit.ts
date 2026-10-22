/**
 * 一次 worker 退出，界面上算「正常」还是「异常」。
 *
 * 产品口径（用户拍板）：**退出码为 0 才算正常；只要不是 0——包括没有退出码
 * （被信号杀死时为 null，或消息里压根没带）——一律算异常。**
 *
 * 守护进程随 `worker-exited` 一并广播它对这次退出的**结论**（`reason`），
 * 有结论时以结论为准：
 *
 * - `NORMAL`：任务自己上报的正常结束，或未上报而退出码为 0；
 * - `USER_STOPPED`：用户（或 MCP、会话回收）主动停止。这**不是故障**，但被停止的 worker
 *   是以非 0 码退出的（见 `main/utils/unexpected-quit-guard.ts`），按退出码看会变成「程序异常退出」，
 *   与「用户点的停止」自相矛盾；
 * - 其余一切有结论的原因（登录状态无效、未上报崩溃、失去响应……）都是异常。
 *
 * 没有结论时（旧形态的消息，例如「停止先于启动到达」那条）才退回看退出码。
 */

export interface WorkerExitPayload {
  /** 退出码；被信号杀死时为 null，消息里没带则为 undefined */
  code?: number | null
  reason?: { code?: string } | null
}

/** 守护进程结论里「不算故障」的那两条 */
const NON_FAULT_REASONS: ReadonlySet<string> = new Set(['NORMAL', 'USER_STOPPED'])

export function isNormalWorkerExit(payload: WorkerExitPayload): boolean {
  const reasonCode = payload.reason?.code
  if (typeof reasonCode === 'string' && reasonCode !== '') {
    return NON_FAULT_REASONS.has(reasonCode)
  }
  return payload.code === 0
}
