import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  SkillDeleteResult,
  SkillInstallResult,
  SkillOpenDirResult,
  SkillScanResult,
  SkillToolId
} from '../../../../common/skillInstaller'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { ANALYTICS_SCENES, SKILL_INSTALLER_ANALYTICS_EVENTS } from '../../../../common/analyticsEvents'

function report(name: string, params: Record<string, unknown> = {}): void {
  baseGtagRenderer(name, { scene: ANALYTICS_SCENES.skillInstaller, ...params })
}

function summarizeScan(result: SkillScanResult) {
  const counts = {
    tool_count: result.tools.length,
    installed_count: 0,
    outdated_count: 0,
    not_installed_count: 0,
    unknown_count: 0,
    app_outdated_count: 0
  }
  for (const tool of result.tools) {
    switch (tool.status) {
      case 'installed':
        counts.installed_count += 1
        break
      case 'outdated':
        counts.outdated_count += 1
        break
      case 'not-installed':
        counts.not_installed_count += 1
        break
      case 'appOutdated':
        counts.app_outdated_count += 1
        break
      default:
        counts.unknown_count += 1
        break
    }
  }
  return counts
}

type BusyKind = 'installing' | 'deleting'

function ipc() {
  return (globalThis as unknown as { electron?: { ipcRenderer?: typeof import('electron').ipcRenderer } })
    .electron?.ipcRenderer
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export const useSkillInstallerStore = defineStore('skillInstaller', () => {
  const scanResult = ref<SkillScanResult | null>(null)
  const scanning = ref(false)
  const busy = ref<Partial<Record<SkillToolId, BusyKind>>>({})

  const hasUpdate = computed(
    () =>
      scanResult.value?.tools.some(
        (tool) => tool.toolInstalled && tool.status === 'outdated'
      ) === true
  )
  const isBusy = computed(() => Object.keys(busy.value).length > 0)

  let cancelled = false

  function labelOf(id: SkillToolId): string {
    return scanResult.value?.tools.find((tool) => tool.id === id)?.label ?? id
  }

  function setBusy(id: SkillToolId, kind: BusyKind): void {
    busy.value = { ...busy.value, [id]: kind }
  }

  function clearBusy(id: SkillToolId): void {
    if (!(id in busy.value)) {
      return
    }
    const next = { ...busy.value }
    delete next[id]
    busy.value = next
  }

  async function scan(): Promise<void> {
    if (scanning.value) {
      return
    }
    scanning.value = true
    try {
      const result = await ipc()?.invoke('skill-installer:scan')
      const normalized = (result as SkillScanResult | undefined) ?? null
      scanResult.value = normalized
      if (normalized && Array.isArray(normalized.tools)) {
        report(SKILL_INSTALLER_ANALYTICS_EVENTS.scanFinished, summarizeScan(normalized))
      } else {
        report(SKILL_INSTALLER_ANALYTICS_EVENTS.scanFailed, { error_code: 'unknown' })
      }
    } catch {
      scanResult.value = null
      report(SKILL_INSTALLER_ANALYTICS_EVENTS.scanFailed, { error_code: 'scan_failed' })
    } finally {
      scanning.value = false
    }
  }

  /** 单个批次内按工具顺序执行，行状态由 busy 表达；关闭对话框时取消 */
  async function installTools(
    toolIds: SkillToolId[],
    forceToolIds: SkillToolId[] = [],
    allowDowngradeIds: SkillToolId[] = []
  ): Promise<SkillInstallResult[]> {
    cancelled = false
    const results: SkillInstallResult[] = []
    for (const id of toolIds) {
      if (cancelled) {
        break
      }
      setBusy(id, 'installing')
      try {
        const result = await ipc()?.invoke('skill-installer:install', {
          toolIds: [id],
          forceToolIds: forceToolIds.includes(id) ? [id] : [],
          allowDowngradeIds: allowDowngradeIds.includes(id) ? [id] : []
        })
        results.push(...(Array.isArray(result) ? (result as SkillInstallResult[]) : []))
      } catch (err) {
        results.push({
          toolId: id,
          label: labelOf(id),
          action: 'install',
          status: 'failed',
          previousVersion: null,
          version: scanResult.value?.bundledVersion ?? '',
          error: toErrorMessage(err)
        })
      } finally {
        clearBusy(id)
      }
    }
    await scan()
    return results
  }

  async function deleteTools(toolIds: SkillToolId[]): Promise<SkillDeleteResult[]> {
    cancelled = false
    const results: SkillDeleteResult[] = []
    for (const id of toolIds) {
      if (cancelled) {
        break
      }
      setBusy(id, 'deleting')
      try {
        const result = await ipc()?.invoke('skill-installer:delete', [id])
        results.push(...(Array.isArray(result) ? (result as SkillDeleteResult[]) : []))
      } catch (err) {
        results.push({
          toolId: id,
          label: labelOf(id),
          status: 'failed',
          error: toErrorMessage(err)
        })
      } finally {
        clearBusy(id)
      }
    }
    await scan()
    return results
  }

  /** 用系统文件管理器打开该工具的 Skill 目录；失败交给调用方提示 */
  async function openSkillDir(id: SkillToolId): Promise<SkillOpenDirResult> {
    try {
      const result = await ipc()?.invoke('skill-installer:open-dir', id)
      return (
        (result as SkillOpenDirResult | undefined) ?? {
          ok: false,
          error: '主进程没有返回结果'
        }
      )
    } catch (err) {
      return { ok: false, error: toErrorMessage(err) }
    }
  }

  function cancel(): void {
    cancelled = true
    ipc()?.send('skill-installer:cancel')
  }

  function resetBusy(): void {
    busy.value = {}
    cancelled = false
  }

  return {
    scanResult,
    scanning,
    busy,
    hasUpdate,
    isBusy,
    scan,
    installTools,
    deleteTools,
    openSkillDir,
    cancel,
    resetBusy
  }
})
