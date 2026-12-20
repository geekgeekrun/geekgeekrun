<template>
  <div class="h-screen flex flex-col flex-items-center flex-justify-center px24px">
    <div>
      <img
        class="block"
        :class="{
          'animate__animated animate__bounce animate__repeat-3': phase !== 'error'
        }"
        :width="256"
        src="@renderer/../../../resources/icon.png"
      />
    </div>
    <div class="mt24px">愿你薪想事成</div>

    <div
      v-if="phase !== 'error'"
      data-testid="startup-loading"
      class="mt24px flex flex-col flex-items-center"
    >
      <div class="text-14px color-#666">{{ busyText || '正在启动核心服务…' }}</div>
      <div v-if="phase === 'slow'" class="mt8px text-12px color-#999">
        仍在启动，请稍候…
      </div>
    </div>

    <div
      v-else
      data-testid="startup-error"
      class="mt24px w100% max-w-560px flex flex-col flex-items-center"
    >
      <div class="text-14px color-#d03050 text-center">{{ failure?.message }}</div>
      <pre
        v-if="failure?.detail"
        class="mt12px w100% max-h-160px overflow-auto whitespace-pre-wrap break-all text-12px color-#666 bg-#f5f5f5 p12px rounded"
        >{{ failure.detail }}</pre
      >
      <div class="mt20px flex gap12px">
        <el-button
          type="primary"
          data-testid="startup-retry"
          :disabled="busy"
          @click="handleRetry"
          >重试</el-button
        >
        <el-button
          v-if="failure?.canForce"
          type="warning"
          data-testid="startup-force-restart"
          :disabled="busy"
          @click="handleForceRestart"
          >强制重启</el-button
        >
        <el-button data-testid="startup-quit" :disabled="busy" @click="handleQuit"
          >退出</el-button
        >
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import { gtagRenderer } from '@renderer/utils/gtag'
import type {
  DaemonLaunchFailure,
  DaemonLaunchResult
} from '../../../../common/startup-contract'

/** 启动页最短展示时间：就绪很快时也不要闪一下 */
const MIN_SPLASH_MS = 400
/** 超过这个时间仍未就绪，给出「仍在启动」提示 */
const SLOW_HINT_MS = 3_000

const router = useRouter()
const phase = ref<'loading' | 'slow' | 'error'>('loading')
const failure = ref<DaemonLaunchFailure | null>(null)
const busy = ref(false)
const busyText = ref('')
const mountedAt = Date.now()
let waitStartedAt = Date.now()
let slowTimer: ReturnType<typeof setTimeout> | null = null
let slowReported = false
const wasSlow = ref(false)

function startupGtag(name: string, params: Record<string, unknown> = {}): void {
  return gtagRenderer(name, { scene: 'bootstrap-splash', ...params })
}

function clearSlowTimer(): void {
  if (slowTimer) {
    clearTimeout(slowTimer)
    slowTimer = null
  }
}

function scheduleSlowHint(): void {
  clearSlowTimer()
  slowTimer = setTimeout(() => {
    if (phase.value === 'loading') {
      phase.value = 'slow'
      wasSlow.value = true
      if (!slowReported) {
        slowReported = true
        startupGtag('startup_slow_hint_shown', {
          elapsed_ms: Math.max(0, Date.now() - mountedAt)
        })
      }
    }
  }, SLOW_HINT_MS)
}

async function enterMainLayout(): Promise<void> {
  try {
    try {
      // 首次运行会在这里打开独立的配置向导窗口，并等到窗口关闭才返回。
      await electron.ipcRenderer.invoke('pre-enter-setting-ui')
    } catch (err) {
      // 首启协议/浏览器检查的失败由主进程决定是否退出；这里只记录
      console.log('pre-enter-setting-ui error', err)
    }
    const remaining = MIN_SPLASH_MS - (Date.now() - mountedAt)
    if (remaining > 0) {
      await sleep(remaining)
    }
    startupGtag('startup_ready', {
      elapsed_ms: Math.max(0, Date.now() - mountedAt),
      was_slow: wasSlow.value
    })
    await router.replace('/main-layout')
  } catch (err) {
    // 路由失败也不要把用户留在 loading 里没有任何出口
    clearSlowTimer()
    startupGtag('startup_enter_main_failed', { error_code: 'enter_main_failed' })
    failure.value = {
      ok: false,
      reason: 'spawn-error',
      message: `进入主界面失败：${err instanceof Error ? err.message : String(err)}`
    }
    phase.value = 'error'
  }
}

function applyResult(result: DaemonLaunchResult): void {
  clearSlowTimer()
  if (result.ok) {
    void enterMainLayout()
    return
  }
  startupGtag('startup_failed', {
    reason: result.reason,
    can_force: Boolean(result.canForce),
    elapsed_ms: Math.max(0, Date.now() - waitStartedAt)
  })
  failure.value = result
  phase.value = 'error'
}

async function startWait(): Promise<void> {
  waitStartedAt = Date.now()
  busyText.value = ''
  phase.value = 'loading'
  failure.value = null
  scheduleSlowHint()
  try {
    applyResult(await window.api.startup.wait())
  } catch (err) {
    // IPC 本身失败（主进程异常退出等）也必须落到失败态，不能永远 loading
    applyResult({
      ok: false,
      reason: 'spawn-error',
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

async function runStartupAction(
  label: string,
  action: () => Promise<DaemonLaunchResult>
): Promise<void> {
  if (busy.value) return
  waitStartedAt = Date.now()
  busy.value = true
  busyText.value = label
  failure.value = null
  phase.value = 'loading'
  scheduleSlowHint()
  try {
    applyResult(await action())
  } catch (err) {
    applyResult({
      ok: false,
      reason: 'spawn-error',
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    busy.value = false
    busyText.value = ''
  }
}

async function handleRetry(): Promise<void> {
  startupGtag('startup_retry_clicked', { reason: failure.value?.reason ?? 'spawn-error' })
  await runStartupAction('正在重试…', () => window.api.startup.retry())
}

async function handleForceRestart(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '当前守护进程没有响应。强制重启会先终止它，再启动新的实例，是否继续？',
      '强制重启',
      {
        type: 'warning',
        confirmButtonText: '强制重启',
        cancelButtonText: '取消',
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
  } catch {
    return
  }
  startupGtag('startup_force_restart_clicked', {
    reason: failure.value?.reason ?? 'unresponsive'
  })
  await runStartupAction('正在强制重启…', () => window.api.startup.forceRestart())
}

async function handleQuit(): Promise<void> {
  if (busy.value) return
  startupGtag('startup_quit_clicked', { reason: failure.value?.reason ?? 'spawn-error' })
  busy.value = true
  busyText.value = '正在退出…'
  try {
    await window.api.startup.quit()
  } catch {
    // 窗口即将关闭
  }
}

onMounted(() => {
  gtagRenderer('bootstrap_mounted')
  void startWait()
})

onUnmounted(clearSlowTimer)
</script>
