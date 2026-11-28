import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  SkillDeleteResult,
  SkillInstallResult,
  SkillScanResult,
  SkillToolId
} from '../../../../common/skillInstaller'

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
      scanResult.value = (result as SkillScanResult | undefined) ?? null
    } catch {
      scanResult.value = null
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
    cancel,
    resetBusy
  }
})
