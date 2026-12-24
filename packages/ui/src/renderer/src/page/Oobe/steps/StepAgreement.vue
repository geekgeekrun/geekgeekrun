<template>
  <div class="oobe-agreement">
    <div v-if="state.agreementAccepted" class="oobe-agreement__accepted">
      <el-icon><CircleCheckFilled /></el-icon>
      <span>你已同意《用户协议》，可以继续下一步。</span>
      <el-button link type="primary" @click="showFrame = !showFrame">
        {{ showFrame ? '收起协议正文' : '查看协议正文' }}
      </el-button>
    </div>
    <div v-if="!state.agreementAccepted || showFrame" class="oobe-agreement__frame-wrap">
      <iframe
        ref="agreementFrame"
        class="oobe-agreement__frame"
        :src="agreementSrc"
        title="用户协议"
        @load="handleFrameLoad"
      ></iframe>
    </div>
    <div v-if="!state.agreementAccepted" class="oobe-agreement__hint">
      <el-icon><InfoFilled /></el-icon>
      请逐条阅读并在协议中勾选；未勾选全部条款时无法继续。协议正文与安装器使用同一份内容。
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useOobeStore } from '../store'
import { useColorScheme } from '@renderer/hooks/useColorScheme'
import { ElIcon, ElMessage } from 'element-plus'
import { CircleCheckFilled, InfoFilled } from '@element-plus/icons-vue'
const store = useOobeStore()
const state = store.state!
const { isDark } = useColorScheme()

// 与 @geekgeekrun/landing-page 的消息契约同源（见该包 README / 首启页实现）：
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

// 初始主题走查询参数，保证 iframe 首帧就是正确配色；后续切换走 postMessage
const agreementSrc = `${AGREEMENT_PAGE}${isDark.value ? '?theme=dark' : ''}${AGREEMENT_HASH}`
const agreementFrame = ref<HTMLIFrameElement | null>(null)
const iframeReady = ref(false)

const postTheme = () => {
  agreementFrame.value?.contentWindow?.postMessage(
    { type: MESSAGE_THEME, scheme: isDark.value ? 'dark' : 'light' },
    '*'
  )
}
const handleFrameLoad = () => {
  iframeReady.value = true
  postTheme()
}
watch(isDark, postTheme)
const showFrame = ref(false)
const checking = ref(false)
let pendingResolve: ((ok: boolean) => void) | null = null
let pendingTimer: ReturnType<typeof setTimeout> | null = null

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
    frameWindow.postMessage({ type: MESSAGE_CHECK_AGREEMENT }, '*')
  })

const handleMessage = (event: MessageEvent) => {
  const data = event.data
  if (!data || typeof data !== 'object') return
  if (data.type === MESSAGE_AGREEMENT_RESULT) {
    settleCheck(data.ok === true)
  } else if (data.type === MESSAGE_OPEN_EXTERNAL && typeof data.url === 'string') {
    window.electron.ipcRenderer.send('open-external-link', data.url)
  }
}

/** 由向导底栏的「同意并继续」调用。 */
async function beforeNext(): Promise<boolean> {
  if (state.agreementAccepted) return true
  if (!iframeReady.value) {
    ElMessage.warning({ message: '协议正在加载，请稍候再试', grouping: true })
    return false
  }
  if (checking.value) return false
  checking.value = true
  const agreed = await askAgreement()
  checking.value = false
  if (!agreed) {
    ElMessage.warning({
      message: '请在协议中勾选全部条款后再继续',
      grouping: true
    })
    return false
  }
  // 勾选完成后关闭之前的警告提示，避免它盖住下一步的标题。
  ElMessage.closeAll()
  await window.api.oobe.acceptAgreement()
  state.agreementAccepted = true
  return true
}

defineExpose({ beforeNext })

onMounted(() => {
  window.addEventListener('message', handleMessage)
})

onBeforeUnmount(() => {
  window.removeEventListener('message', handleMessage)
  settleCheck(false)
})
</script>
