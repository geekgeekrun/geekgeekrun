import { ElectronAPI } from '@electron-toolkit/preload'
import type { DaemonLaunchResult } from '../common/startup-contract'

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
      /** 启动状态：等待就绪 / 重试 / 强制重启 / 退出（失败返回结果对象，不 reject） */
      startup: {
        wait: () => Promise<DaemonLaunchResult>
        retry: () => Promise<DaemonLaunchResult>
        forceRestart: () => Promise<DaemonLaunchResult>
        quit: () => Promise<void>
      }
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
        /** 打开独立的 Prompt 生成向导窗口；完成返回条件，取消返回 null */
        openWizard: (payload: {
          showCompanyDescription?: boolean
          initialNotSuitConfig?: Record<string, number>
          initialActiveRange?: number
        }) => Promise<Record<string, unknown> | null>
      }
      /** 向导窗口页：取参数、回传结果 */
      promptWizard: {
        getParams: () => Promise<{
          showCompanyDescription: boolean
          initialNotSuitConfig: Record<string, number>
          initialActiveRange: number
        }>
        finish: (conditions: Record<string, unknown>) => Promise<boolean>
        cancel: () => Promise<boolean>
      }
      /** messageBox 页面：取弹窗参数 */
      getMessageBoxParams: () => Promise<{
        type?: 'none' | 'info' | 'warning' | 'error' | 'question'
        message: string
        detail?: string
        buttons?: string[]
      }>
    }
  }
  declare const electron: Window['electron']
  declare const api: Window['api']
}

export { DaemonEndpointInfo, AutostartStatus }
