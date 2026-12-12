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
 * OOBE（首次配置向导）的两个存储标志。
 *
 * - started：向导第一次展示时写入。只要它存在、完成标志不存在，下次启动就必须
 *   继续展示向导——即使用户中途已经登录 BOSS（有有效 Cookie），也不能被「老用户
 *   迁移」误判为已经走完向导。
 * - complete：向导完成时写入，之后自动入口不再展示向导。
 *
 * 路径与 first-launch-notice-window 同源（同一个运行时目录），测试经
 * GEEKGEEKRUN_HOME 隔离。
 */
const runtimeStoragePath = path.join(getRuntimeFolderPath(), 'storage')

export const oobeStartedFlagPath = path.join(runtimeStoragePath, 'ui-oobe-started-flag')
export const oobeCompleteFlagPath = path.join(runtimeStoragePath, 'ui-oobe-complete-flag')

function writeFlag(flagPath: string): void {
  ensureStorageFileExist()
  fs.writeFileSync(flagPath, buildInfo.version)
}

export function isOobeStarted(): boolean {
  return fs.existsSync(oobeStartedFlagPath)
}

export function isOobeComplete(): boolean {
  return fs.existsSync(oobeCompleteFlagPath)
}

/** 向导即将展示时调用。重复写入无副作用。 */
export function markOobeStarted(): void {
  if (isOobeStarted()) return
  writeFlag(oobeStartedFlagPath)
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
 *  2. 已开始（上次中途退出）→ 展示，避免被第 3 条迁移掉；
 *  3. 有有效 Cookie → 老用户，静默写完成标志并跳过；
 *  4. 其余 → 展示。
 */
export function shouldShowOobe(): boolean {
  if (isOobeComplete()) return false
  if (isOobeStarted()) return true
  if (hasValidBossCookie()) {
    markOobeComplete({ acceptedAgreement: false })
    return false
  }
  return true
}
