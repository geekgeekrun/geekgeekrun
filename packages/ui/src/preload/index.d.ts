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

interface OobeBrowserInfo {
  executablePath: string
  browser: string
  engine?: string
  compatibility?: string
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      /** 查询守护进程 endpoint + token；null 表示守护进程未启动 */
      getDaemonEndpoint: () => Promise<DaemonEndpointInfo | null>
      /** 模态子窗口的父窗口遮罩：订阅拦截状态、点击后聚焦子窗口 */
      modalChild: {
        focus: () => Promise<boolean>
        onParentInputBlocked: (listener: (blocked: boolean) => void) => () => void
      }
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
          requestId?: string
        }) => Promise<{ prompt: string; warning: string | null }>
        cancelBuildPrompt: (requestId: string) => Promise<boolean>
        generateRules: (payload: {
          prompt: string
        }) => Promise<{ fields: Record<string, unknown>; errors: string[]; reasoning: string }>
        generateSearchConditions: (payload: {
          form?: Record<string, unknown>
        }) => Promise<{
          jobSourceList: Record<string, unknown>[]
          staticCombineRecommendJobFilterConditions: Record<string, unknown>[]
          combineRecommendJobFilterType: number
          errors: string[]
          reasoning?: string
        }>
        explainFilters: (payload: {
          config?: Record<string, unknown>
          requestId?: string
          scopeSelectionHidden?: boolean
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
      /** 首次配置向导（OOBE）的控制面：所有配置写入仍由主进程完成 */
      oobe: {
        getInitialState: () => Promise<{
          cookieValid: boolean
          lastBrowser: OobeBrowserInfo | null
          llmConfigList: Record<string, unknown>[]
          llmConfigured: boolean
          agreementAccepted: boolean
          oobeCompleted: boolean
        }>
        detectBrowser: () => Promise<OobeBrowserInfo | null>
        getLastBrowser: () => Promise<OobeBrowserInfo | null>
        saveBrowser: (info: OobeBrowserInfo) => Promise<OobeBrowserInfo>
        downloadBrowser: () => Promise<OobeBrowserInfo | null>
        acceptAgreement: () => Promise<void>
        startLogin: () => Promise<{ ok: boolean; cookieValid: boolean; message?: string }>
        saveLlmConfig: (config: Record<string, unknown>) => Promise<{
          llmConfigList: Record<string, unknown>[]
          llmConfigured: boolean
        }>
        overwriteLlmConfig: (config: Record<string, unknown>) => Promise<{
          llmConfigList: Record<string, unknown>[]
          llmConfigured: boolean
        }>
        openLlmConfigWindow: () => Promise<{
          saved: boolean
          llmConfigList: Record<string, unknown>[]
          llmConfigured: boolean
        }>
        testLlmConfig: (
          config: Record<string, unknown>
        ) => Promise<{ ok: boolean; message: string }>
        /** 覆盖前读取旧 boss.json，用于把旧筛选条件写入历史记录。 */
        getPreviousBossConfig: () => Promise<Record<string, unknown>>
        saveCompleteConfig: (
          payload: Record<string, unknown>
        ) => Promise<Record<string, unknown>>
        complete: () => Promise<void>
        exitApp: () => Promise<void>
        openWizard: () => Promise<{ completed: boolean }>
        /** 主面板监听：向导完成并关闭后刷新配置。 */
        onCompleted: (listener: () => void) => () => void
        finishWizard: () => void
        closeWizard: (options?: { completed?: boolean }) => void
        setCloseGuard: (active: boolean) => void
        setCurrentScreen: (snapshot: {
          screen_key: string
          step_key?: string
          step_index?: number
          sub_view?: string
        }) => void
        onCloseRequested: (listener: () => void) => () => void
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
