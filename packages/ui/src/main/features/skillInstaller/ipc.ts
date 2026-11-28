import fs from 'node:fs'
import { ipcMain, shell } from 'electron'
import type {
  SkillDeleteResult,
  SkillInstallResult,
  SkillOpenDirResult,
  SkillScanResult,
  SkillToolId
} from '../../../common/skillInstaller'
import { deleteSkills, installSkills, requestSkillInstallCancel } from './install'
import { scanSkills } from './scan'
import { findSkillTool, getToolPaths, isSkillToolId, resolveSkillHome } from './tools'

export const SKILL_INSTALLER_CHANNELS = {
  scan: 'skill-installer:scan',
  install: 'skill-installer:install',
  delete: 'skill-installer:delete',
  cancel: 'skill-installer:cancel',
  openDir: 'skill-installer:open-dir'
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
  ipcMain.removeHandler?.(SKILL_INSTALLER_CHANNELS.openDir)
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

  ipcMain.handle(
    SKILL_INSTALLER_CHANNELS.openDir,
    async (_event, toolId: unknown): Promise<SkillOpenDirResult> => {
      // 只接受白名单 id；目录由主进程推导，渲染层不能传任意路径
      if (!isSkillToolId(toolId)) {
        return { ok: false, error: '未知的 Skill 工具' }
      }
      const tool = findSkillTool(toolId)
      const skillDir = getToolPaths(resolveSkillHome(), tool).skillDir
      try {
        if (!fs.statSync(skillDir).isDirectory()) {
          return { ok: false, error: 'Skill 目录不是文件夹' }
        }
      } catch {
        return { ok: false, error: 'Skill 目录不存在' }
      }
      try {
        const error = await shell.openPath(skillDir)
        return error ? { ok: false, error } : { ok: true }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    }
  )

  ipcMain.on(SKILL_INSTALLER_CHANNELS.cancel, () => requestSkillInstallCancel())
}
