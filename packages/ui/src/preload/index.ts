import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { STARTUP_IPC, type DaemonLaunchResult } from '../common/startup-contract'

type OobeBrowserInfo = {
  executablePath: string
  browser: string
  engine?: string
  compatibility?: string
}

// 模态子窗口（配置向导/简历维护）打开期间，父窗口需要拦截点击。
// 状态在 preload 里缓存一份，这样即使主进程的广播比渲染层挂载更早，订阅者也能立刻拿到当前值。
let modalChildParentInputBlocked = false
const modalChildParentInputBlockedListeners = new Set<(blocked: boolean) => void>()
ipcRenderer.on('modal-child:parent-input-blocked', (_event, blocked) => {
  modalChildParentInputBlocked = blocked === true
  for (const listener of modalChildParentInputBlockedListeners) {
    listener(modalChildParentInputBlocked)
  }
})

// Custom APIs for renderer
const api = {
  /**
   * 模态子窗口的父窗口遮罩。
   *
   * 配置向导、简历维护在 macOS 上用非 modal 子窗口保留原生标题栏；父窗口
   * 渲染层铺一层透明遮罩拦截点击，并在这里把焦点交还当前子窗口。
   */
  modalChild: {
    focus: (): Promise<boolean> => ipcRenderer.invoke('modal-child:focus'),
    onParentInputBlocked: (listener: (blocked: boolean) => void): (() => void) => {
      modalChildParentInputBlockedListeners.add(listener)
      listener(modalChildParentInputBlocked)
      return () => {
        modalChildParentInputBlockedListeners.delete(listener)
      }
    }
  },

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
   * 桌面启动状态：等待就绪 / 重试 / 强制重启 / 退出。
   *
   * 返回值是结果对象（见 `common/startup-contract`），失败不 reject——渲染层要拿
   * `reason` / `message` / `canForce` 决定展示哪些操作。
   */
  startup: {
    wait: (): Promise<DaemonLaunchResult> => ipcRenderer.invoke(STARTUP_IPC.wait),
    retry: (): Promise<DaemonLaunchResult> => ipcRenderer.invoke(STARTUP_IPC.retry),
    forceRestart: (): Promise<DaemonLaunchResult> =>
      ipcRenderer.invoke(STARTUP_IPC.forceRestart),
    quit: (): Promise<void> => ipcRenderer.invoke(STARTUP_IPC.quit)
  },

  /**
   * messageBox 渲染页向主进程请求弹窗参数（type / message / detail / buttons）。
   *
   * 只被 `#/messageBox` 路由使用。IPC handler 在主进程的 messageBoxWindow
   * 工厂里通过 `ipcMain.handleOnce` 注册，拿到 params 后立即销毁，防止泄漏。
   */
  /** 职位筛选创作工具：Prompt 生成/润色、Prompt→正则、筛选解释。 */
  filterAuthoring: {
    buildPrompt: (payload: {
      form?: Record<string, unknown>
      wizard?: Record<string, unknown>
      draft?: string
      mode?: 'local' | 'llm'
      requestId?: string
    }): Promise<{ prompt: string; warning: string | null }> =>
      ipcRenderer.invoke('filter-authoring:build-prompt', payload),
    cancelBuildPrompt: (requestId: string): Promise<boolean> =>
      ipcRenderer.invoke('filter-authoring:cancel-build-prompt', requestId),
    generateRules: (payload: {
      prompt: string
    }): Promise<{ fields: Record<string, unknown>; errors: string[]; reasoning: string }> =>
      ipcRenderer.invoke('filter-authoring:generate-rules', payload),
    generateSearchConditions: (payload: {
      form?: Record<string, unknown>
    }): Promise<{
      jobSourceList: Record<string, unknown>[]
      staticCombineRecommendJobFilterConditions: Record<string, unknown>[]
      combineRecommendJobFilterType: number
      errors: string[]
      reasoning?: string
    }> => ipcRenderer.invoke('filter-authoring:generate-search-conditions', payload),
    explainFilters: (payload: {
      config?: Record<string, unknown>
      requestId?: string
      scopeSelectionHidden?: boolean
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
    /** 打开独立的 Prompt 生成向导窗口；完成返回条件，取消返回 null。 */
    openWizard: (payload: {
      showCompanyDescription?: boolean
      initialNotSuitConfig?: Record<string, number>
      initialActiveRange?: number
    }): Promise<Record<string, unknown> | null> =>
      ipcRenderer.invoke('filter-authoring:open-wizard', payload)
  },

  /**
   * 首次配置向导（OOBE）的控制面。
   *
   * 只暴露动作与结果，不把主进程的浏览器解析/登录子进程细节带进渲染层；
   * 所有配置写入仍由主进程完成。
   */
  oobe: {
    getInitialState: (): Promise<{
      cookieValid: boolean
      lastBrowser: OobeBrowserInfo | null
      llmConfigList: Record<string, unknown>[]
      llmConfigured: boolean
      agreementAccepted: boolean
      oobeCompleted: boolean
    }> => ipcRenderer.invoke('oobe:get-initial-state'),
    detectBrowser: (): Promise<OobeBrowserInfo | null> => ipcRenderer.invoke('oobe:detect-browser'),
    getLastBrowser: (): Promise<OobeBrowserInfo | null> =>
      ipcRenderer.invoke('oobe:get-last-browser'),
    saveBrowser: (info: OobeBrowserInfo): Promise<OobeBrowserInfo> =>
      ipcRenderer.invoke('oobe:save-browser', info),
    downloadBrowser: (): Promise<OobeBrowserInfo | null> =>
      ipcRenderer.invoke('oobe:download-browser'),
    acceptAgreement: (): Promise<void> => ipcRenderer.invoke('oobe:accept-agreement'),
    startLogin: (): Promise<{
      ok: boolean
      cookieValid: boolean
      message?: string
    }> => ipcRenderer.invoke('oobe:start-login'),
    saveLlmConfig: (
      config: Record<string, unknown>
    ): Promise<{
      llmConfigList: Record<string, unknown>[]
      llmConfigured: boolean
    }> => ipcRenderer.invoke('oobe:save-llm-config', config),
    /** 重置后保存：只保留当前表单这一份配置，覆盖整份 llm.json。 */
    overwriteLlmConfig: (
      config: Record<string, unknown>
    ): Promise<{
      llmConfigList: Record<string, unknown>[]
      llmConfigured: boolean
    }> => ipcRenderer.invoke('oobe:overwrite-llm-config', config),
    /** 打开完整的大模型配置窗口；保存或取消关闭后返回。 */
    openLlmConfigWindow: (): Promise<{
      saved: boolean
      llmConfigList: Record<string, unknown>[]
      llmConfigured: boolean
    }> => ipcRenderer.invoke('oobe:open-llm-config-window'),
    testLlmConfig: (config: Record<string, unknown>): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke('oobe:test-llm-config', config),
    /** 覆盖前读取旧 boss.json，用于把旧筛选条件写入历史记录。 */
    getPreviousBossConfig: (): Promise<Record<string, unknown>> =>
      ipcRenderer.invoke('oobe:get-previous-boss-config'),
    /** 用向导结果整体覆盖 boss.json（未出现的字段回落模板默认值）。 */
    saveCompleteConfig: (payload: Record<string, unknown>): Promise<Record<string, unknown>> =>
      ipcRenderer.invoke('oobe:save-complete-config', payload),
    complete: (): Promise<void> => ipcRenderer.invoke('oobe:complete'),
    exitApp: (): Promise<void> => ipcRenderer.invoke('oobe:exit-app'),
    /** 主面板重新打开配置向导（独立模态窗口），完成返回 true。 */
    openWizard: (): Promise<{ completed: boolean }> => ipcRenderer.invoke('oobe:open-wizard'),
    /** 主面板监听：向导完成并关闭后刷新配置。 */
    onCompleted: (listener: () => void): (() => void) => {
      const handler = () => listener()
      ipcRenderer.on('oobe:completed', handler)
      return () => ipcRenderer.removeListener('oobe:completed', handler)
    },
    /** 向导窗口专用：通知主进程“配置已完成”，随后关闭窗口。 */
    finishWizard: (): void => ipcRenderer.send('oobe:window-complete'),
    /** 向导窗口专用：关闭窗口；跳过向导时带 completed 标记（只写完成标志，不发配置更新通知）。 */
    closeWizard: (options?: { completed?: boolean }): void =>
      ipcRenderer.send('oobe:window-close', options),
    /** 欢迎页拦截系统关闭按钮：开启后主进程会先请渲染层确认。 */
    setCloseGuard: (active: boolean): void => {
      ipcRenderer.send('oobe:set-close-guard', active)
    },
    /** 同步当前屏幕/子视图快照，供主进程在点窗口关闭按钮时记录所在步骤。 */
    setCurrentScreen: (snapshot: {
      screen_key: string
      step_key?: string
      step_index?: number
      sub_view?: string
    }): void => {
      ipcRenderer.send('oobe:set-current-screen', snapshot)
    },
    /** 用户点系统关闭按钮、且当前处于欢迎页时触发。 */
    onCloseRequested: (listener: () => void): (() => void) => {
      const handler = () => listener()
      ipcRenderer.on('oobe:close-requested', handler)
      return () => ipcRenderer.removeListener('oobe:close-requested', handler)
    }
  },

  /** 仅 `#/promptWizard` 页使用：取窗口参数、回传结果。 */
  promptWizard: {
    getParams: (): Promise<{
      showCompanyDescription: boolean
      initialNotSuitConfig: Record<string, number>
      initialActiveRange: number
    }> => ipcRenderer.invoke('prompt-wizard:get-params'),
    finish: (conditions: Record<string, unknown>): Promise<boolean> =>
      ipcRenderer.invoke('prompt-wizard:finish', conditions),
    cancel: (): Promise<boolean> => ipcRenderer.invoke('prompt-wizard:cancel')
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
