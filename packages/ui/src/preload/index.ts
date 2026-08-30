import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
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
  } | null> => ipcRenderer.invoke('get-daemon-endpoint')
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
