import fs from 'fs'
import path from 'path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { ensureStorageFileExist } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import buildInfo from '../../common/build-info.json'

/**
 * 首启协议标志的纯读写。
 *
 * 单独放在这里是为了让 OOBE 的标志判定（`features/oobe/state.ts`）不必 import
 * `first-launch-notice-window.ts`——后者会拉起 BrowserWindow / ipcMain，
 * 纯 Node 单测里不该碰 Electron。窗口侧仍 re-export 这两个函数，既有调用方不变。
 */
export const firstLaunchNoticeApproveFlagPath = path.join(
  getRuntimeFolderPath(),
  'storage',
  'ui-first-launch-notice-flag'
)

export const isFirstLaunchNoticeApproveFlagExist = () =>
  fs.existsSync(firstLaunchNoticeApproveFlagPath)

export const createFirstLaunchNoticeApproveFlag = () => {
  ensureStorageFileExist()
  fs.writeFileSync(firstLaunchNoticeApproveFlagPath, buildInfo.version)
}
