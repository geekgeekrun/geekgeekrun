import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
  /**
   * 开机自启的读写。
   *
   * 两个方法都返回**实际状态**（含 available / unavailableReason），
   * 而不是回显入参——开发态与受管设备上系统可能根本不允许设置，
   * 界面必须能如实显示"设不了，因为 X"。
   */
  autostart: {
    get: (): Promise<{
      enabled: boolean
      available: boolean
      unavailableReason: string | null
    }> => ipcRenderer.invoke('get-autostart'),
    set: (
      enabled: boolean
    ): Promise<{ enabled: boolean; available: boolean; unavailableReason: string | null }> =>
      ipcRenderer.invoke('set-autostart', enabled)
  },

  /**
   * 向主进程查询守护进程的 endpoint + token。
   *
   * 每次需要用守护进程前调用一次——因为守护进程重启后端口和令牌都会变，
   * preload 的一次性注入会拿到旧值。返回 null 表示守护进程未启动。
   *
   * 渲染层**不自己读锁文件**——design D2：浏览器里根本没有锁文件。
   */
  getDaemonEndpoint: (): Promise<{
    endpoint: string
    token: string
    pid: number | null
    version: string | null
  } | null> => ipcRenderer.invoke('get-daemon-endpoint'),

  /**
   * messageBox 渲染页向主进程请求弹窗参数（type / message / detail / buttons）。
   *
   * 只被 `#/messageBox` 路由使用。IPC handler 在主进程的 messageBoxWindow
   * 工厂里通过 `ipcMain.handleOnce` 注册，拿到 params 后立即销毁，防止泄漏。
   */
  /** 职位筛选创作工具：Prompt 生成/润色、Prompt→正则、匹配测试。 */
  filterAuthoring: {
    buildPrompt: (payload: {
      form?: Record<string, unknown>
      wizard?: Record<string, unknown>
      draft?: string
      mode?: 'local' | 'llm'
    }): Promise<{ prompt: string; warning: string | null }> =>
      ipcRenderer.invoke('filter-authoring:build-prompt', payload),
    generateRules: (payload: {
      prompt: string
    }): Promise<{ fields: Record<string, unknown>; errors: string[]; reasoning: string }> =>
      ipcRenderer.invoke('filter-authoring:generate-rules', payload),
    explainFilters: (payload: {
      config?: Record<string, unknown>
      requestId?: string
    }): Promise<{ explanation: string; reasoning: string }> =>
      ipcRenderer.invoke('filter-authoring:explain-filters', payload),
    onExplainFiltersChunk: (
      listener: (chunk: {
        requestId: string
        type: 'reasoning' | 'content'
        delta: string
      }) => void
    ) => {
      const handler = (_event: unknown, chunk: Parameters<typeof listener>[0]) => listener(chunk)
      ipcRenderer.on('filter-authoring:explain-filters-chunk', handler)
      return () => ipcRenderer.removeListener('filter-authoring:explain-filters-chunk', handler)
    },
    evaluate: (payload: {
      config?: Record<string, unknown>
      jobs?: Array<Record<string, unknown>>
      skipMissingFields?: boolean
    }): Promise<
      Array<{
        job: Record<string, unknown>
        result: {
          matched: boolean
          reasons: Array<{ code: string; label: string; detail: string }>
          skipped: Array<{ code: string; label: string }>
        }
      }>
    > => ipcRenderer.invoke('filter-authoring:evaluate', payload),
    evaluateAi: (payload: {
      config?: Record<string, unknown>
      jobs?: Array<Record<string, unknown>>
      prompt: string
    }): Promise<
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
    > => ipcRenderer.invoke('filter-authoring:evaluate-ai', payload)
  },

  getMessageBoxParams: (): Promise<{
    type?: 'none' | 'info' | 'warning' | 'error' | 'question'
    message: string
    detail?: string
    buttons?: string[]
  }> => ipcRenderer.invoke('messagebox:get-params')
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
