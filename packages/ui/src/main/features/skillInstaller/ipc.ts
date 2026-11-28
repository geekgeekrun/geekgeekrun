import { ipcMain } from 'electron'
import type { SkillInstallResult, SkillScanResult } from '../../../common/skillInstaller'
import { installSkills, requestSkillInstallCancel } from './install'
import { scanSkills } from './scan'

export const SKILL_INSTALLER_CHANNELS = {
  scan: 'skill-installer:scan',
  install: 'skill-installer:install',
  cancel: 'skill-installer:cancel',
  progress: 'skill-installer:progress'
} as const

/**
 * 安装器 IPC。
 *
 * 渲染层只能传预定义的工具 id；扫描/写入全部在主进程完成，路径不可由页面指定。
 * 进度通过 `skill-installer:progress` 推回发起安装的窗口。
 */
export function registerSkillInstallerIpc(): void {
  // 单测里的 ipcMain 替身只实现注册所需的最小方法，清理调用要允许缺失
  ipcMain.removeHandler?.(SKILL_INSTALLER_CHANNELS.scan)
  ipcMain.removeHandler?.(SKILL_INSTALLER_CHANNELS.install)
  ipcMain.removeAllListeners?.(SKILL_INSTALLER_CHANNELS.cancel)

  ipcMain.handle(SKILL_INSTALLER_CHANNELS.scan, (): SkillScanResult => scanSkills())

  ipcMain.handle(
    SKILL_INSTALLER_CHANNELS.install,
    async (event, toolIds: unknown): Promise<SkillInstallResult[]> =>
      installSkills(Array.isArray(toolIds) ? toolIds : [], {
        onProgress: (progress) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send(SKILL_INSTALLER_CHANNELS.progress, progress)
          }
        }
      })
  )

  ipcMain.on(SKILL_INSTALLER_CHANNELS.cancel, () => requestSkillInstallCancel())
}
