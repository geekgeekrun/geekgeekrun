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
    }
  }
  declare const electron: Window['electron']
  declare const api: Window['api']
}

export { DaemonEndpointInfo, AutostartStatus }
