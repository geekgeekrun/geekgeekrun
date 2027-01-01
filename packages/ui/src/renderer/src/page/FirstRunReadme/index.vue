<template>
  <div class="first-run-readme">
    <iframe
      ref="agreementFrame"
      class="first-run-readme__frame"
      :src="agreementSrc"
      title="用户协议"
      @load="postTheme"
    ></iframe>
    <footer class="first-run-readme__footer">
      <div class="first-run-readme__actions">
        <el-button type="text" @click="handleCancel">退出程序</el-button>
        <el-button type="primary" :loading="checking" @click="handleSubmit"
          >我已经阅读，并接受上方所提及的相关风险，并决定继续使用本程序</el-button
        >
      </div>
    </footer>
  </div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { useColorScheme } from '@renderer/hooks/useColorScheme'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'

// 与 @geekgeekrun/landing-page 的消息契约同源（见该包 README）：
//   宿主 -> iframe：geekgeekrun:check-agreement
//   iframe -> 宿主：geekgeekrun:agreement-result { ok }
//   iframe -> 宿主：geekgeekrun:open-external { url }
//   宿主 -> iframe：geekgeekrun:theme { scheme: 'light' | 'dark' }
const MESSAGE_CHECK_AGREEMENT = 'geekgeekrun:check-agreement'
const MESSAGE_AGREEMENT_RESULT = 'geekgeekrun:agreement-result'
const MESSAGE_OPEN_EXTERNAL = 'geekgeekrun:open-external'
const MESSAGE_THEME = 'geekgeekrun:theme'
const AGREEMENT_PAGE = 'landing-page/page.html'
const AGREEMENT_HASH = '#/term-of-use'
const CHECK_TIMEOUT_MS = 3000

const gtagRenderer = (name: string, params?: object) => {
  return baseGtagRenderer(name, {
    scene: 'first-run-agreement',
    ...params
  })
}
const electron = window.electron
const { isDark } = useColorScheme()

// 初始主题走查询参数，保证 iframe 首帧就是正确配色；后续切换走 postMessage
const agreementSrc = `${AGREEMENT_PAGE}${isDark.value ? '?theme=dark' : ''}${AGREEMENT_HASH}`
const agreementFrame = ref<HTMLIFrameElement | null>(null)
const checking = ref(false)
let pendingResolve: ((ok: boolean) => void) | null = null
let pendingTimer: ReturnType<typeof setTimeout> | null = null

const postTheme = () => {
  agreementFrame.value?.contentWindow?.postMessage(
    { type: MESSAGE_THEME, scheme: isDark.value ? 'dark' : 'light' },
    '*'
  )
}
watch(isDark, postTheme)

const settleCheck = (ok: boolean) => {
  if (!pendingResolve) return
  const resolve = pendingResolve
  pendingResolve = null
  if (pendingTimer) {
    clearTimeout(pendingTimer)
    pendingTimer = null
  }
  checking.value = false
  resolve(ok)
}

const askAgreement = () =>
  new Promise<boolean>((resolve) => {
    const frameWindow = agreementFrame.value?.contentWindow
    if (!frameWindow) {
      resolve(false)
      return
    }
    pendingResolve = resolve
    pendingTimer = setTimeout(() => settleCheck(false), CHECK_TIMEOUT_MS)
    // 生产环境外层与 iframe 都是 file://，跨文档直接调函数会被同源策略拦住，只能走 postMessage。
    frameWindow.postMessage({ type: MESSAGE_CHECK_AGREEMENT }, '*')
  })

const handleMessage = (event: MessageEvent) => {
  const data = event.data
  if (!data || typeof data !== 'object') return
  if (data.type === MESSAGE_AGREEMENT_RESULT) {
    settleCheck(data.ok === true)
  } else if (data.type === MESSAGE_OPEN_EXTERNAL && typeof data.url === 'string') {
    electron.ipcRenderer.send('open-external-link', data.url)
  }
}

const handleCancel = async () => {
  gtagRenderer('cancel_clicked')
  await sleep(500)
  window.close()
}

const handleSubmit = async () => {
  if (checking.value) return
  gtagRenderer('submit_clicked')
  checking.value = true
  const agreed = await askAgreement()
  checking.value = false
  if (!agreed) {
    gtagRenderer('agreement_not_finish_read_tip_displayed')
    return
  }
  electron.ipcRenderer.send('first-launch-notice-approve')
  gtagRenderer('submit_done')
}

onMounted(() => {
  window.addEventListener('message', handleMessage)
})

onBeforeUnmount(() => {
  window.removeEventListener('message', handleMessage)
  settleCheck(false)
})
</script>

<style lang="scss" scoped>
.first-run-readme {
  box-sizing: border-box;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  .first-run-readme__frame {
    flex: 1;
    width: 100%;
    border: 0;
    background-color: var(--el-bg-color);
  }
  .first-run-readme__footer {
    flex: 0;
    background-color: var(--app-fill-subtle);
    padding-top: 10px;
    padding-bottom: 10px;
  }
  .first-run-readme__actions {
    display: flex;
    justify-content: flex-end;
    width: 880px;
    max-width: 100%;
    margin-left: auto;
    margin-right: auto;
    padding-left: 16px;
    padding-right: 16px;
  }
}
</style>
