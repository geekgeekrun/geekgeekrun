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
 * 向导不再记录「开始/进行中」状态：中途关窗后下次启动不会续跑到原步骤，
 * 也不会因为中途登录过 BOSS 就被特殊保留。是否自动展示只看「是否完成」
 * 与「是否已有有效 BOSS 登录凭据」。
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
 * 「老用户迁移」路径传 false，绝不能因为迁移而替用户写协议同意标志。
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
 * 判定顺序（从强到弱）：
 *  1. 已完成 → 不展示；
 *  2. 有有效 Cookie → 老用户，静默写完成标志并跳过；
 *  3. 其余 → 展示。
 *
 * `GEEKGEEKRUN_FORCE_OOBE=1` 只供 E2E / 本地调试强制打开向导；生产入口不设置。
 */
export function shouldShowOobe(): boolean {
  if (process.env.GEEKGEEKRUN_FORCE_OOBE === '1') return true
  if (isOobeComplete()) return false
  if (hasValidBossCookie()) {
    markOobeComplete({ acceptedAgreement: false })
    return false
  }
  return true
}
