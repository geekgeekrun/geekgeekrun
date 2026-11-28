import { ipcMain } from 'electron'
import type {
  SkillDeleteResult,
  SkillInstallResult,
  SkillScanResult,
  SkillToolId
} from '../../../common/skillInstaller'
import { deleteSkills, installSkills, requestSkillInstallCancel } from './install'
import { scanSkills } from './scan'

export const SKILL_INSTALLER_CHANNELS = {
  scan: 'skill-installer:scan',
  install: 'skill-installer:install',
  delete: 'skill-installer:delete',
  cancel: 'skill-installer:cancel'
} as const

/**
 * 安装/删除 IPC。
 *
 * 渲染层只能传预定义的工具 id；扫描/写入全部在主进程完成，路径不可由页面指定。
 * 行内的「正在安装/正在删除」由渲染层维护，主进程不再推送进度事件。
 */
export function registerSkillInstallerIpc(): void {
  // 单测里的 ipcMain 替身只实现注册所需的最小方法，清理调用要允许缺失
  ipcMain.removeHandler?.(SKILL_INSTALLER_CHANNELS.scan)
  ipcMain.removeHandler?.(SKILL_INSTALLER_CHANNELS.install)
  ipcMain.removeHandler?.(SKILL_INSTALLER_CHANNELS.delete)
  ipcMain.removeAllListeners?.(SKILL_INSTALLER_CHANNELS.cancel)

  ipcMain.handle(SKILL_INSTALLER_CHANNELS.scan, (): SkillScanResult => scanSkills())

  ipcMain.handle(
    SKILL_INSTALLER_CHANNELS.install,
    async (_event, payload: unknown): Promise<SkillInstallResult[]> => {
      const body = Array.isArray(payload)
        ? { toolIds: payload, forceToolIds: [], allowDowngradeIds: [] }
        : ((payload ?? {}) as {
            toolIds?: unknown
            forceToolIds?: unknown
            allowDowngradeIds?: unknown
          })
      return installSkills(
        Array.isArray(body.toolIds) ? (body.toolIds as SkillToolId[]) : [],
        {
          forceToolIds: Array.isArray(body.forceToolIds)
            ? (body.forceToolIds as SkillToolId[])
            : [],
          allowDowngradeIds: Array.isArray(body.allowDowngradeIds)
            ? (body.allowDowngradeIds as SkillToolId[])
            : []
        }
      )
    }
  )

  ipcMain.handle(
    SKILL_INSTALLER_CHANNELS.delete,
    async (_event, toolIds: unknown): Promise<SkillDeleteResult[]> =>
      deleteSkills(Array.isArray(toolIds) ? toolIds : [])
  )

  ipcMain.on(SKILL_INSTALLER_CHANNELS.cancel, () => requestSkillInstallCancel())
}
