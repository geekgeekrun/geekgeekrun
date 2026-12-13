import fs from 'fs'
import path from 'path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { ensureStorageFileExist } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { readStorageFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import buildInfo from '../../../common/build-info.json'
import { checkCookieListFormat } from '../../../common/utils/cookie'
import {
  createFirstLaunchNoticeApproveFlag,
  isFirstLaunchNoticeApproveFlagExist
} from '../first-launch-flag'

/**
 * OOBE（首次配置向导）的完成标志。
 *
 * 向导只记录完成标志，不记录「开始/进行中」状态：中途关窗后下次启动从
 * 欢迎页重新开始，不会续跑到原步骤。是否自动展示只看完成标志——包括从旧
 * 版本升级、还没有完成标志的老用户；用户可在欢迎页选择「暂不配置，直接进入主界面」。
 *
 * 路径与 first-launch-notice-window 同源（同一个运行时目录），测试经
 * GEEKGEEKRUN_HOME 隔离。
 */
const runtimeStoragePath = path.join(getRuntimeFolderPath(), 'storage')

export const oobeCompleteFlagPath = path.join(runtimeStoragePath, 'ui-oobe-complete-flag')

function writeFlag(flagPath: string): void {
  ensureStorageFileExist()
  fs.writeFileSync(flagPath, buildInfo.version)
}

export function isOobeComplete(): boolean {
  return fs.existsSync(oobeCompleteFlagPath)
}

/**
 * 向导完成时调用。
 *
 * `acceptedAgreement` 只在用户确实在向导里同意过协议（或协议标志本来就在）时为 true；
 * 完成与跳过都按当前协议标志传入，绝不能替没同意过的用户写协议同意标志。
 */
export function markOobeComplete({ acceptedAgreement = false } = {}): void {
  if (acceptedAgreement && !isFirstLaunchNoticeApproveFlagExist()) {
    createFirstLaunchNoticeApproveFlag()
  }
  if (!isOobeComplete()) {
    writeFlag(oobeCompleteFlagPath)
  }
}

/**
 * 用户是否已有过一次真实使用经历。
 *
 * 只认**格式有效**的 BOSS Cookie：安装器可能在安装阶段写好协议标志，所以协议标志
 * 不能用来区分新老用户；浏览器记录也可能是向导中途保存的，同样不能作为依据。
 * Cookie 文件不存在或为默认空数组时，都算新用户。
 */
export function hasValidBossCookie(): boolean {
  try {
    const cookies = readStorageFile('boss-cookies.json')
    return Boolean(checkCookieListFormat(cookies))
  } catch {
    return false
  }
}

/**
 * 自动入口是否应展示配置向导。
 *
 * 只按完成标志判定：没有完成标志（包括从旧版本升级的老用户）就展示一次，
 * 有完成标志就不自动展示。有效 Cookie 不是静默跳过的依据——老用户升级后
 * 同样会看到一次向导；用户可在欢迎页点「暂不配置，直接进入主界面」跳过
 * （该动作会写完成标志），之后不会反复被打断。
 *
 * `GEEKGEEKRUN_FORCE_OOBE=1` 只供 E2E / 本地调试强制打开向导；生产入口不设置。
 */
export function shouldShowOobe(): boolean {
  if (process.env.GEEKGEEKRUN_FORCE_OOBE === '1') return true
  return !isOobeComplete()
}
