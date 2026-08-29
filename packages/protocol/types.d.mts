/** 守护进程消息的载荷形状。与 `events.mjs` 的常量一一对应。 */

export interface StartWorkerPayload {
  workerId: string
  command: string
  args: string[]
  env?: Record<string, string>
}

export interface StopWorkerPayload {
  workerId: string
}

export interface PrerequisiteStep {
  id: string
  status: 'pending' | 'fulfilled' | 'rejected'
}

export interface WorkerToGuiMessagePayload {
  workerId: string
  data: {
    type: string
    step?: PrerequisiteStep
    runRecordId?: number
    [key: string]: unknown
  }
}

export interface WorkerScreenshotPayload {
  workerId: string
  /** jpeg / base64 */
  image: string
}

export interface WorkerExitedBroadcast {
  workerId: string
  code: number | null
  signal: NodeJS.Signals | null
  restarting: boolean
  restartCount: number
}

export interface WorkerDisconnectedBroadcast {
  workerId: string
  message: string
}

export interface WorkerStatus {
  workerId: string
  status: string
  restartCount: number
  args?: string[]
  latestScreenshot?: string
  latestScreenshotAt?: number
}

export interface GetStatusResponse {
  success: true
  workers: WorkerStatus[]
}

/** 任务退出前上报的原因。 */
export interface ExitReportPayload {
  /** 哪一次运行。守护进程据此归因，而不是靠幂等键 */
  taskId: string
  /** 退出原因的字符串 code。注册表里查不到的一律视为可重启 */
  code: string
  /** 面向用户的说明。缺省时由注册表提供 */
  message?: string
  /**
   * 结构化上下文。
   *
   * **必须是结构化对象，不能是拼好的字符串**：退出原因带上下文的价值在于界面能
   * 呈现「在第 37 个岗位、开聊步骤失败」，进而做分组、统计或跳转；拼成一句中文
   * 之后，界面就只能原样显示。
   */
  detail?: Record<string, unknown>
  /** 上报时刻（毫秒时间戳） */
  at: number
}

/** 上报的应答。任务收到它才安全退出。 */
export interface ExitReportAck {
  accepted: boolean
  /** 守护进程据此原因判定是否重启 */
  restartable: boolean
}

/** 一次任务退出的最终结论（无论来自上报还是合成），经事件通道广播。 */
export interface TaskExitedBroadcast {
  taskId: string
  /** 幂等键，即线协议里的 workerId */
  singletonKey: string
  code: string
  message: string
  detail?: Record<string, unknown>
  /** 原因是上报来的还是守护进程合成的 */
  source: 'reported' | 'synthesized'
  restarting: boolean
  restartCount: number
}
