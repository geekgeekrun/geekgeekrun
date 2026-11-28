import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  SkillInstallProgress,
  SkillInstallResult,
  SkillScanResult,
  SkillToolId
} from '../../../../common/skillInstaller'

function ipc() {
  return (globalThis as unknown as { electron?: { ipcRenderer?: typeof import('electron').ipcRenderer } })
    .electron?.ipcRenderer
}

export const useSkillInstallerStore = defineStore('skillInstaller', () => {
  const scanResult = ref<SkillScanResult | null>(null)
  const scanning = ref(false)
  const installing = ref(false)
  const progress = ref<SkillInstallProgress | null>(null)
  const results = ref<SkillInstallResult[] | null>(null)
  const installError = ref<string | null>(null)

  const hasUpdate = computed(
    () =>
      scanResult.value?.tools.some(
        (tool) => tool.toolInstalled && tool.status === 'outdated'
      ) === true
  )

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

  async function install(toolIds: SkillToolId[]): Promise<void> {
    if (installing.value) {
      return
    }
    installing.value = true
    progress.value = null
    results.value = null
    installError.value = null
    try {
      const result = await ipc()?.invoke('skill-installer:install', toolIds)
      results.value = Array.isArray(result) ? (result as SkillInstallResult[]) : []
    } catch (err) {
      installError.value = err instanceof Error ? err.message : String(err)
      results.value = []
    } finally {
      installing.value = false
    }
  }

  function cancel(): void {
    ipc()?.send('skill-installer:cancel')
  }

  function resetRun(): void {
    progress.value = null
    results.value = null
    installError.value = null
  }

  return {
    scanResult,
    scanning,
    installing,
    progress,
    results,
    installError,
    hasUpdate,
    scan,
    install,
    cancel,
    resetRun
  }
})
