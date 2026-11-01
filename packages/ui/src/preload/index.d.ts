import { ElectronAPI } from '@electron-toolkit/preload'

interface AutostartStatus {
  enabled: boolean
  available: boolean
  unavailableReason: string | null
}

interface DaemonEndpointInfo {
  endpoint: string
  token: string
  pid: number | null
  version: string | null
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      /** 查询守护进程 endpoint + token；null 表示守护进程未启动 */
      getDaemonEndpoint: () => Promise<DaemonEndpointInfo | null>
      /** 开机自启：读写都返回实际状态（含是否可设置与原因） */
      autostart: {
        get: () => Promise<AutostartStatus>
        set: (enabled: boolean) => Promise<AutostartStatus>
      }
      /** 职位筛选创作工具，模型密钥只在主进程读取 */
      filterAuthoring: {
        buildPrompt: (payload: {
          form?: Record<string, unknown>
          wizard?: Record<string, unknown>
          draft?: string
          mode?: 'local' | 'llm'
        }) => Promise<{ prompt: string; warning: string | null }>
        generateRules: (payload: {
          prompt: string
        }) => Promise<{ fields: Record<string, unknown>; errors: string[]; reasoning: string }>
        explainFilters: (payload: {
          config?: Record<string, unknown>
          requestId?: string
        }) => Promise<{ explanation: string; reasoning: string }>
        onExplainFiltersChunk: (
          listener: (chunk: {
            requestId: string
            type: 'reasoning' | 'content'
            delta: string
          }) => void
        ) => () => void
        evaluate: (payload: {
          config?: Record<string, unknown>
          jobs?: Array<Record<string, unknown>>
          skipMissingFields?: boolean
        }) => Promise<
          Array<{
            job: Record<string, unknown>
            result: {
              matched: boolean
              reasons: Array<{ code: string; label: string; detail: string }>
              skipped: Array<{ code: string; label: string }>
            }
          }>
        >
        evaluateAi: (payload: {
          config?: Record<string, unknown>
          jobs?: Array<Record<string, unknown>>
          prompt: string
        }) => Promise<
          Array<{
            job: Record<string, unknown>
            result: {
              matched: boolean
              status: 'match' | 'mismatch' | 'unknown'
              reason: string
              reasonType: string
              reasons: Array<{ code: string; label: string; detail: string }>
            }
          }>
        >
      }
    }
  }
  declare const electron: Window['electron']
  declare const api: Window['api']
}

export { DaemonEndpointInfo, AutostartStatus }
