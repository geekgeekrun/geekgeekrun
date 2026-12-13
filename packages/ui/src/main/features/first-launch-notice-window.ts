import { ipcMain } from 'electron'
import {
  createFirstLaunchNoticeWindow,
  firstLaunchNoticeWindow
} from '../window/firstLaunchNoticeWindow'
import {
  createFirstLaunchNoticeApproveFlag,
  firstLaunchNoticeApproveFlagPath,
  isFirstLaunchNoticeApproveFlagExist
} from './first-launch-flag'

// 历史调用方从本模块导入标志读写；实际实现已移到纯模块，避免 OOBE 判定引入 Electron。
export {
  createFirstLaunchNoticeApproveFlag,
  firstLaunchNoticeApproveFlagPath,
  isFirstLaunchNoticeApproveFlagExist
}

export async function waitForUserApproveAgreement({ windowOption } = {}) {
  return new Promise((resolve, reject) => {
    createFirstLaunchNoticeWindow({ ...windowOption })
    let processDone = false
    function handler() {
      processDone = true
      firstLaunchNoticeWindow.close()
    }
    ipcMain.once('first-launch-notice-approve', handler)
    firstLaunchNoticeWindow.once('closed', () => {
      ipcMain.off('first-launch-notice-approve', handler)
      if (processDone) {
        resolve(true)
      } else {
        reject(new Error('USER_CANCELLED'))
      }
    })
  })
}
