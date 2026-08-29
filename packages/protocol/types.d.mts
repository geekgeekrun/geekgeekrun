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
