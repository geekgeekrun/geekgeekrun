<template>
  <div class="oobe-browser">
    <div v-if="detecting && !state.browser.info" class="oobe-browser__loading">
      <el-icon class="is-loading"><Loading /></el-icon>
      <div>
        <b>正在查找可用浏览器…</b>
        <span>会优先使用本程序下载的浏览器，其次检查系统里已安装的 Chrome / Edge 等。</span>
      </div>
    </div>

    <template v-else-if="state.browser.info">
      <div class="oobe-browser__card">
        <div class="oobe-browser__meta">
          <div class="oobe-browser__name">
            {{ displayName.family }}
            <el-tag size="small" type="success" effect="plain">可用</el-tag>
            <el-tag
              v-if="state.browser.info.compatibility === 'managed'"
              size="small"
              effect="plain"
              >本程序下载</el-tag
            >
          </div>
          <div v-if="displayName.version" class="oobe-browser__version">
            {{ displayName.version }}
          </div>
          <div class="oobe-browser__path" :title="state.browser.info.executablePath">
            {{ state.browser.info.executablePath }}
          </div>
          <div class="oobe-browser__compatibility">{{ compatibilityText }}</div>
        </div>
        <el-button class="oobe-btn oobe-btn--ghost" :loading="detecting" @click="detect">
          重新检测
        </el-button>
      </div>

      <div class="oobe-browser__actions">
        <el-button class="oobe-btn oobe-btn--soft" :loading="downloading" @click="downloadBrowser">
          <el-icon><Download /></el-icon>
          直接下载 Chrome
        </el-button>
        <el-button class="oobe-btn oobe-btn--soft" @click="chooseFile">
          <el-icon><FolderOpened /></el-icon>
          换个浏览器
        </el-button>
      </div>
      <div class="oobe-browser__tip">
        本程序只会用这个浏览器访问 BOSS 直聘；不会影响你平时使用的浏览器和登录状态。
      </div>
    </template>

    <template v-else>
      <div class="oobe-empty">
        <div class="oobe-empty__icon">
          <el-icon><Monitor /></el-icon>
        </div>
        <div class="oobe-empty__title">未在你电脑上找到所需浏览器</div>
        <div class="oobe-empty__desc">
          本程序需要 Chrome / Edge 等 Chromium 内核浏览器。你可以直接下载一个仅供本程序使用的
          Chrome，也可以手动指定已安装的浏览器。
        </div>
        <div class="oobe-empty__actions">
          <el-button
            class="oobe-btn oobe-btn--primary"
            :loading="downloading"
            @click="downloadBrowser"
          >
            <el-icon><Download /></el-icon>
            直接下载
          </el-button>
          <el-button class="oobe-btn oobe-btn--soft" @click="chooseFile">
            <el-icon><FolderOpened /></el-icon>
            手动查找
          </el-button>
        </div>
        <div v-if="state.browser.skipped" class="oobe-empty__skipped">
          已跳过浏览器配置。稍后可以在左侧导航「编辑浏览器偏好」中重新配置。
        </div>
        <el-button link type="primary" :loading="detecting" @click="detect">重新检测</el-button>
      </div>
    </template>

    <div v-if="error" class="oobe-inline-error">{{ error }}</div>
    <div v-if="notice" class="oobe-inline-warning">{{ notice }}</div>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed, onMounted, ref } from 'vue'
import { ElIcon, ElMessage } from 'element-plus'
import { Download, FolderOpened, Loading, Monitor } from '@element-plus/icons-vue'
import { toIpcPlain } from '../model'
import { oobeGtag } from '../analytics'
const store = useOobeStore()
const state = store.state!

const detecting = ref(false)
const downloading = ref(false)
const error = ref('')
const notice = ref('')

const displayName = computed(() => {
  const raw = state.browser.info?.browser?.trim() ?? ''
  const matched = raw.match(/^(.*?)\s+(\d[\w.]*)$/)
  if (matched) return { family: matched[1], version: matched[2] }
  return { family: raw || 'Chromium 浏览器', version: '' }
})

const compatibilityText = computed(() => {
  switch (state.browser.info?.compatibility) {
    case 'verified':
      return '已验证兼容当前版本的 BOSS 直聘'
    case 'degraded':
      return '浏览器内核版本较低，可能遇到兼容问题'
    case 'managed':
      return '本程序下载并管理的浏览器，兼容性有保证'
    default:
      return '手动指定的浏览器，如遇问题可换用其他浏览器'
  }
})

async function detect(): Promise<void> {
  if (detecting.value) return
  detecting.value = true
  error.value = ''
  notice.value = ''
  const previous = state.browser.info
  try {
    const info = await window.api.oobe.detectBrowser()
    state.browser.checked = true
    if (info) {
      state.browser.info = info
      state.browser.skipped = false
    } else if (previous) {
      // 重新检测没找到新结果时，不能把已经可用的浏览器判成「未找到」。
      state.browser.info = previous
      notice.value = '这次没有检测到新的浏览器，仍在继续使用上面这个可用浏览器。'
    } else {
      state.browser.info = null
    }
  } catch (err) {
    state.browser.checked = true
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    detecting.value = false
  }
}

async function chooseFile(): Promise<void> {
  try {
    const platform = await window.electron.ipcRenderer.invoke('get-os-platform')
    const chooseResult = await window.electron.ipcRenderer.invoke('choose-file', {
      fileChooserConfig: {
        properties: ['openFile', 'treatPackageAsDirectory'],
        filters: [
          {
            name: '可执行文件',
            extensions: platform === 'win32' ? ['exe'] : ['']
          },
          { name: '所有文件', extensions: ['*'] }
        ]
      }
    })
    if (chooseResult?.canceled || !chooseResult?.filePaths?.length) return
    const executablePath: string = chooseResult.filePaths[0]
    const err = await window.electron.ipcRenderer.invoke('check-executable-file', executablePath)
    if (err) {
      ElMessage.error({ message: err.message ?? '文件无效', grouping: true })
      return
    }
    state.browser.info = {
      executablePath,
      browser: guessBrowserName(executablePath),
      engine: 'chromium',
      compatibility: 'user-specified'
    }
    state.browser.checked = true
    state.browser.skipped = false
  } catch (err) {
    ElMessage.error({
      message: err instanceof Error ? err.message : String(err),
      grouping: true
    })
  }
}

function guessBrowserName(executablePath: string): string {
  const lower = executablePath.toLowerCase()
  if (lower.includes('edge')) return 'Microsoft Edge'
  if (lower.includes('opera')) return 'Opera'
  if (lower.includes('yandex')) return 'Yandex Browser'
  if (lower.includes('chrome')) return 'Google Chrome'
  return '手动选择的浏览器'
}

async function downloadBrowser(): Promise<void> {
  if (downloading.value) return
  downloading.value = true
  oobeGtag('oobe_browser_download_clicked')
  try {
    const info = await window.api.oobe.downloadBrowser()
    oobeGtag('oobe_browser_download_result', { ok: Boolean(info) })
    if (!info) {
      ElMessage.info({ message: '已取消下载', grouping: true })
      return
    }
    state.browser.info = info
    state.browser.checked = true
    state.browser.skipped = false
    ElMessage.success({ message: '浏览器下载完成，可以使用了', grouping: true })
  } catch (err) {
    oobeGtag('oobe_browser_download_result', { ok: false })
    ElMessage.error({
      message: `下载失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  } finally {
    downloading.value = false
  }
}

async function beforeNext(): Promise<boolean> {
  if (detecting.value || downloading.value) {
    ElMessage.warning({ message: '正在处理浏览器，请稍候再试', grouping: true })
    return false
  }
  const info = state.browser.info
  if (!info) {
    state.browser.skipped = true
    oobeGtag('oobe_browser_step_advanced', { has_browser: false })
    return true
  }
  try {
    await window.api.oobe.saveBrowser(toIpcPlain(info))
    state.browser.skipped = false
    oobeGtag('oobe_browser_step_advanced', { has_browser: true })
    return true
  } catch (err) {
    ElMessage.error({
      message: `保存浏览器设置失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
    return false
  }
}

defineExpose({ beforeNext })

onMounted(() => {
  if (!state.browser.info && !state.browser.checked && !state.browser.skipped) {
    void detect()
  }
})
</script>
