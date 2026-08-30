import { ElectronAPI } from '@electron-toolkit/preload'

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
    }
  }
  declare const electron: Window['electron']
  declare const api: Window['api']
}

export { DaemonEndpointInfo }
