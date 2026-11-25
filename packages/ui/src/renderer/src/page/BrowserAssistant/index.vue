<template>
  <div class="h-screen of-hidden flex flex-col flex-items-center flex-justify-between">
    <div flex-1 of-hidden w-full>
      <el-form ref="formRef" :model="formData" :rules="rules" flex flex-col of-hidden h-full>
        <div class="bg-#f6f6f6" flex-0>
          <div class="w-90% ml-auto mr-auto pt24px pb16px">
            <div class="font-size-14px font-500">浏览器引擎</div>
            <el-radio-group v-model="selectedEngine" class="mt10px" @change="handleEngineChange">
              <el-radio-button
                v-for="item in engineStatuses"
                :key="item.engine"
                :value="item.engine"
                :disabled="!item.available"
              >
                {{ engineLabel(item.engine) }}
                <span v-if="item.available && !item.installed" class="color-#999 font-size-12px">
                  （未安装）
                </span>
              </el-radio-button>
            </el-radio-group>
            <div v-if="selectedEngine !== 'chromium'" class="mt10px flex flex-items-center gap10px">
              <el-button
                v-if="!currentEngineInstalled"
                type="primary"
                :loading="isEngineDownloading"
                @click="handleDownloadSelectedEngine"
              >
                下载 {{ engineLabel(selectedEngine) }}
              </el-button>
              <span v-else class="font-size-13px color-#666">
                已安装：{{ currentEngineStatus?.executablePath }}
              </span>
            </div>
            <div v-if="selectedEngine !== 'chromium'" class="font-size-13px color-#666 mt6px">
              {{ engineLabel(selectedEngine) }} 由 Playwright 自管构建提供，首次使用需要下载。
            </div>
            <el-alert
              v-if="selectedEngine !== 'chromium'"
              class="mt10px"
              type="info"
              :closable="false"
              show-icon
              title="自动开聊目前仍只支持 Chromium 内核浏览器"
            />
          </div>
          <div v-if="detection" class="w-90% ml-auto mr-auto pb16px">
            <el-alert
              :type="detection.compatibility === 'degraded' ? 'warning' : 'success'"
              :closable="false"
              show-icon
            >
              <template #title>
                已检测到：{{ detection.browser || detection.executablePath }}
                <span class="ml10px">{{ compatibilityLabel(detection.compatibility) }}</span>
              </template>
              <div v-if="detection.compatibility === 'degraded'">
                该浏览器内核版本低于推荐值，部分功能可能不正常。建议改用已验证的浏览器。
              </div>
            </el-alert>
          </div>
          <el-form-item
            class="w-90% pb24px ml-auto mr-auto mb-0"
            label="浏览器可执行文件路径"
            label-position="top"
            prop="browserPath"
          >
            <div flex flex-1>
              <el-input v-model="formData.browserPath" :disabled="selectedEngine !== 'chromium'" />
              <el-button
                type="primary"
                :loading="isAutoDetectLoading"
                @click="autoDetectPuppeteerExecutable"
                >自动检测</el-button
              >
              <el-button
                v-if="selectedEngine === 'chromium'"
                :style="{ marginLeft: 0 }"
                @click="chooseExecutableFile"
                >手动选择</el-button
              >
            </div>
          </el-form-item>
        </div>
        <div flex-1 of-auto font-size-14px line-height-1.5em>
          <div mt10px ml-auto mr-auto class="w-90%">
            <div>常见问题</div>
            <div ref="faqMainRef" class="faq-main">
              <details class="faq-item" data-faq-id="cannot-auto-find-executable">
                <summary>“自动检测”点击后提示“未检测到可用浏览器的可执行文件”？</summary>
                <div class="faq-answer">
                  请尝试如下方案之一来处理：
                  <ul pl1em m0>
                    <li>
                      方案一：通过本程序下载 Google Chrome for Testing
                      {{ EXPECT_CHROMIUM_BUILD_ID }} -
                      <a href="javascript:;" @click="handleClickLaunchBrowserDownloader">点击此处</a
                      >即可下载；这个浏览器仅供本程序使用，不会影响到当前 Google Chrome
                      安装。本程序开发过程中主要是使用这个浏览器测试的，<span color-orange
                        >可以保证兼容性</span
                      >。网络波动，有一定概率下载失败；如多次尝试后确实不能下载成功，请尝试方案二。<span
                        color-orange
                        >（推荐）</span
                      >
                    </li>
                    <li>
                      方案二：手动安装 Google Chrome 最新版本 -
                      <a href="javascript:;" @click="handleOpenChromeDownloadPage">点击此处</a>打开
                      Google Chrome
                      官方网站，找到浏览器下载页面来下载安装程序。下载完毕后，执行安装程序。安装完成后，点击上方<a
                        href="javascript:;"
                        :loading="isAutoDetectLoading"
                        @click="autoDetectPuppeteerExecutable"
                        >自动检测</a
                      >按钮再次尝试。截至本程序开发时（2026.2.7）Google Chrome 最新版本为
                      144.0.7559.133
                      ，多数情况下本程序都可以正常工作，但由于浏览器会自动升级，版本不固定，可能存在<span
                        color-orange
                        >浏览器升级后某些功能不兼容导致本程序不能正确运行</span
                      >的问题。如果您确实遇到不能正常运行的问题，请<a
                        href="javascript:;"
                        @click="handleFeedbackClick"
                        >提交 Issue</a
                      >来反馈，同时请再尝试方案一。
                    </li>
                  </ul>
                  <div>
                    如果你选择的是 Firefox / WebKit 引擎，请先在上方点击下载；它们由 Playwright
                    自管构建提供，不参与系统浏览器自动检测。
                  </div>
                </div>
              </details>
              <details class="faq-item" data-faq-id="manual-select-browser-prerequisite">
                <summary>
                  如果要手动选择浏览器，可选择的浏览器有哪些？对于浏览器有什么要求？
                </summary>
                <div class="faq-answer">
                  <div>
                    截至本程序开发时（2026.2.7），已确定支持的各操作系统下的浏览器及版本包括：
                  </div>
                  <ul>
                    <li>
                      <div>macOS</div>
                      <ul>
                        <li>Google Chrome for Testing {{ EXPECT_CHROMIUM_BUILD_ID }}</li>
                        <li>Google Chrome 144.0.7559.133</li>
                        <li>Microsoft Edge 144.0.3719.115</li>
                      </ul>
                    </li>
                    <li>
                      <div>Windows</div>
                      <ul>
                        <li>Google Chrome for Testing {{ EXPECT_CHROMIUM_BUILD_ID }}</li>
                        <li>Google Chrome 144.0.7559.133</li>
                        <li>Microsoft Edge 144.0.3719.93</li>
                        <li>Opera 127.0.5778.14（基于 Chromium 143.0.7499.194）</li>
                        <li>Yandex Browser 25.12.3.1126 （基于 Chromium 142.0.7444.1126）</li>
                      </ul>
                    </li>
                    <li>
                      <div>Linux (Ubuntu)</div>
                      <ul>
                        <li>Google Chrome for Testing {{ EXPECT_CHROMIUM_BUILD_ID }}</li>
                      </ul>
                    </li>
                  </ul>
                  <div>
                    下列浏览器可以使用，但由于Chromium内核版本低于本程序设置的版本，可能存在潜在问题，不一定能完全支持所有功能，你可以尝试进行配置：
                  </div>
                  <ul>
                    <li>
                      <div>Windows</div>
                      <ul>
                        <li>360 安全浏览器 16.1.2552.64 （基于 Chromium 132.0.6834.83）</li>
                        <li>360 极速浏览器X 23.1.1187.64 （基于 Chromium 132.0.6805.0）</li>
                        <li>夸克 6.4.0.728 （基于 Chromium 130.0.6723.44）</li>
                      </ul>
                    </li>
                  </ul>
                  <div>下列 Chromium 浏览器经过测试已明确不可用：</div>
                  <ul>
                    <li>
                      <div>Windows</div>
                      <ul>
                        <li>QQ 浏览器 20.1.0 （基于 Chromium 116.0.5845.97）</li>
                        <li>搜狗高速浏览器 13.8 （基于 Chromium 116.0.5845.97）</li>
                        <li>猎豹浏览器（基于 Chromium 112.0.5615.138）</li>
                        <li>Brave 1.86.148 （基于 Chromium 144.0.7559.133）</li>
                      </ul>
                    </li>
                  </ul>
                  <div>
                    本程序现在支持 Chromium、Firefox、WebKit 三种引擎。Chromium
                    可使用上表中的系统浏览器；Firefox / WebKit 由 Playwright
                    自管构建提供，首次使用需要下载，且仅用于登录、手动逛站与已读不回催单。自动开聊目前仍只支持
                    Chromium 内核浏览器。对于 Chromium 内核浏览器，本程序<span color-orange
                      >需要 {{ EXPECT_CHROMIUM_BUILD_ID }} 或更高内核版本</span
                    >，你可以打开想要尝试的浏览器，访问 “chrome://version” 找到 “用户代理” / “User
                    Agent” 行查看当前内核版本。
                  </div>
                </div>
              </details>
              <details class="faq-item" data-faq-id="firefox-webkit-support">
                <summary>Firefox / WebKit 支持哪些功能？</summary>
                <div class="faq-answer">
                  Firefox / WebKit 由 Playwright
                  自管构建提供，用于登录、手动逛站与已读不回催单；首次使用需要下载。自动开聊目前仍只支持
                  Chromium 内核浏览器。
                </div>
              </details>
              <details
                class="faq-item"
                data-faq-id="what-will-happen-when-select-unsupported-browser"
              >
                <summary>如果我选择了一个不支持的浏览器，会发生什么？</summary>
                <div class="faq-answer">
                  <div>可能会发生的情况：</div>
                  <ul>
                    <li>浏览器将会启动，但会开启一个空白页面，之后浏览器不会做任何事</li>
                    <li>浏览器启动失败，你不会看到任何界面</li>
                    <li>浏览器会每隔一段时间打开一个新的浏览器窗口</li>
                  </ul>
                </div>
              </details>
              <details class="faq-item" data-faq-id="what-will-happen-when-select-other-file">
                <summary>如果我选择了一个不是浏览器的可执行文件，会发生什么？</summary>
                <div class="faq-answer">
                  <div>可能会发生的情况：</div>
                  <ul>
                    <li>可执行文件将会启动，但不会受到本程序控制</li>
                    <li>可执行文件闪退并报错，闪退后会自动重启，继续报错</li>
                    <li>可执行文件会不断运行多个实例</li>
                  </ul>
                </div>
              </details>
            </div>
          </div>
        </div>
      </el-form>
    </div>
    <div class="bg-#f8f8f8 pb10px pt10px w-full flex-0">
      <div
        :style="{
          display: 'flex',
          justifyContent: 'end',
          width: '90%',
          margin: '0 auto',
          paddingLeft: '',
          paddingRight: ''
        }"
      >
        <el-button @click="handleCancel">取消</el-button>
        <el-button type="primary" @click="handleSave">确定</el-button>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useRouter } from 'vue-router'
import { computed, nextTick, onMounted, ref } from 'vue'
import debounce from 'lodash/debounce'
import { ElMessage } from 'element-plus'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { EXPECT_CHROMIUM_BUILD_ID } from '../../../../common/constant'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'

const { ipcRenderer } = electron
useRouter()

type BrowserEngine = 'chromium' | 'firefox' | 'webkit'
interface EngineStatus {
  engine: BrowserEngine
  available: boolean
  installed: boolean
  executablePath: string | null
}
interface BrowserDetection {
  browser: string
  executablePath: string
  compatibility?: string
  engine?: BrowserEngine
}

const gtagRenderer = (name, params?: object) => {
  return baseGtagRenderer(name, {
    scene: 'browser-assistant',
    ...params
  })
}

const handleOpenChromeDownloadPage = debounce(
  async () => {
    gtagRenderer('open_chrome_download_page_clicked')
    ipcRenderer.send('open-external-link', 'https://www.google.cn/chrome/')
  },
  1000,
  { leading: true, trailing: false }
)

const formData = ref({
  browserPath: ''
})
const selectedEngine = ref<BrowserEngine>('chromium')
const engineStatuses = ref<EngineStatus[]>([])
const isEngineDownloading = ref(false)
const detection = ref<BrowserDetection | null>(null)

const currentEngineStatus = computed(
  () => engineStatuses.value.find((item) => item.engine === selectedEngine.value) ?? null
)
const currentEngineInstalled = computed(() => Boolean(currentEngineStatus.value?.installed))

const engineLabel = (engine: BrowserEngine) =>
  engine === 'chromium' ? 'Chromium' : engine === 'firefox' ? 'Firefox' : 'WebKit'

const compatibilityLabel = (compatibility?: string) => {
  switch (compatibility) {
    case 'verified':
      return '已验证'
    case 'degraded':
      return '降级可用'
    case 'managed':
      return '程序自管'
    case 'user-specified':
      return '手动指定'
    default:
      return '未知'
  }
}

const rules = {
  browserPath: {
    validator: async (_, value, callback) => {
      if (!value?.trim()) {
        callback(new Error('请输入浏览器可执行文件路径'))
        return
      }
      const err = await ipcRenderer.invoke('check-executable-file', value)
      if (err) {
        callback(err?.message ?? '文件无效 - 未知原因')
      } else {
        callback()
      }
    },
    trigger: 'blur'
  }
}

const setManagedDetection = (engine: BrowserEngine, executablePath: string) => {
  formData.value.browserPath = executablePath
  detection.value = {
    browser: `Playwright ${engineLabel(engine)}`,
    executablePath,
    compatibility: 'managed',
    engine
  }
}

const refreshEngineStatuses = async () => {
  const statuses = await ipcRenderer.invoke('get-playwright-engine-statuses')
  engineStatuses.value = Array.isArray(statuses) ? statuses : []
  if (selectedEngine.value !== 'chromium') {
    const current = engineStatuses.value.find((item) => item.engine === selectedEngine.value)
    if (current?.installed && current.executablePath) {
      setManagedDetection(selectedEngine.value, current.executablePath)
    }
  }
}

const handleEngineChange = async () => {
  gtagRenderer('browser_engine_changed', { engine: selectedEngine.value })
  if (selectedEngine.value === 'chromium') {
    const last = await ipcRenderer.invoke('get-last-used-and-available-browser')
    if (last?.executablePath && (last.engine ?? 'chromium') === 'chromium') {
      formData.value.browserPath = last.executablePath
      detection.value = {
        browser: last.browser ?? '',
        executablePath: last.executablePath,
        compatibility: last.compatibility,
        engine: 'chromium'
      }
    } else {
      formData.value.browserPath = ''
      detection.value = null
    }
    return
  }
  const current = engineStatuses.value.find((item) => item.engine === selectedEngine.value)
  if (current?.installed && current.executablePath) {
    setManagedDetection(selectedEngine.value, current.executablePath)
  } else {
    formData.value.browserPath = ''
    detection.value = null
  }
}

const isAutoDetectLoading = ref(false)
async function autoDetectPuppeteerExecutable() {
  gtagRenderer('auto_detect_pptr_exe_clicked')
  if (selectedEngine.value !== 'chromium') {
    const current = engineStatuses.value.find((item) => item.engine === selectedEngine.value)
    if (current?.installed && current.executablePath) {
      setManagedDetection(selectedEngine.value, current.executablePath)
      await nextTick()
      await formRef.value.validateField()
      return
    }
    ElMessage({
      message: `未检测到已安装的 ${engineLabel(selectedEngine.value)}，请先点击下载`,
      type: 'warning',
      grouping: true
    })
    return
  }
  isAutoDetectLoading.value = true
  await sleep(50)
  try {
    const result = await ipcRenderer.invoke('get-any-available-puppeteer-executable', {
      ignoreCached: true,
      noSave: true
    })
    if (!result) {
      gtagRenderer('auto_detect_pptr_exe_not_found')
      ElMessage({
        message: '未检测到可用浏览器的可执行文件',
        type: 'warning',
        grouping: true
      })
      return
    }
    gtagRenderer('auto_detect_pptr_exe_done', {
      isUseCached: !!(
        result.executablePath?.includes(`cache`) && result.executablePath?.includes(`.geekgeekrun`)
      ),
      executableName: result.executablePath?.split(/\/|\\/).pop() ?? ''
    })
    formData.value.browserPath = result.executablePath
    detection.value = {
      browser: result.browser ?? '',
      executablePath: result.executablePath,
      compatibility: result.compatibility,
      engine: result.engine ?? 'chromium'
    }
    ElMessage({
      message: '已找到可用浏览器，可执行文件路径已填入输入框',
      type: 'success',
      grouping: true
    })
    await nextTick()
    await formRef.value.validateField()
  } finally {
    isAutoDetectLoading.value = false
  }
}

async function chooseExecutableFile() {
  gtagRenderer('choose_pptr_exe_clicked')
  const chooseResult = await ipcRenderer.invoke('choose-file', {
    fileChooserConfig: {
      properties: ['openFile', 'treatPackageAsDirectory'],
      filters: [
        {
          name: '可执行文件',
          extensions: (await ipcRenderer.invoke('get-os-platform')) === 'win32' ? ['exe'] : ['']
        },
        { name: '所有文件', extensions: ['*'] }
      ]
    }
  })
  if (chooseResult.canceled || !chooseResult.filePaths?.length) {
    gtagRenderer('choose_pptr_exe_cancelled')
    return
  }
  formData.value.browserPath = chooseResult.filePaths[0]
  detection.value = {
    browser: '',
    executablePath: chooseResult.filePaths[0],
    compatibility: 'user-specified',
    engine: 'chromium'
  }
  gtagRenderer('choose_pptr_exe_done', {
    executableName: chooseResult.filePaths[0]?.split(/\/|\\/).pop() ?? ''
  })
  await nextTick()
  await formRef.value.validateField()
}

const handleDownloadSelectedEngine = async () => {
  if (selectedEngine.value === 'chromium') return
  isEngineDownloading.value = true
  try {
    const downloadedPath = await ipcRenderer.invoke('download-browser-with-downloader', {
      engine: selectedEngine.value
    })
    if (downloadedPath) {
      setManagedDetection(selectedEngine.value, downloadedPath)
      await refreshEngineStatuses()
      ElMessage({
        message: '浏览器下载成功',
        type: 'success',
        grouping: true
      })
      gtagRenderer('browser_engine_downloaded', { engine: selectedEngine.value })
    }
  } catch (err) {
    gtagRenderer('browser_engine_download_cancelled', { engine: selectedEngine.value })
  } finally {
    isEngineDownloading.value = false
  }
}

function handleCancel() {
  gtagRenderer('cancel_clicked')
  window.close()
}
const formRef = ref()
async function handleSave() {
  gtagRenderer('save_clicked', {
    engine: selectedEngine.value,
    executablePath: formData.value.browserPath,
    executableName: formData.value.browserPath?.split(/\/|\\/).pop() ?? ''
  })
  try {
    await formRef.value.validate()
    const engine = selectedEngine.value
    await ipcRenderer.invoke('save-browser-config', {
      executablePath: formData.value.browserPath,
      browser: detection.value?.browser ?? '',
      engine,
      compatibility:
        detection.value?.compatibility ?? (engine === 'chromium' ? 'user-specified' : 'managed')
    })
    await ipcRenderer.send('browser-config-saved')
    gtagRenderer('save_done', {
      engine,
      executablePath: formData.value.browserPath,
      executableName: formData.value.browserPath?.split(/\/|\\/).pop() ?? ''
    })
  } catch (err) {
    gtagRenderer('save_validate_failed', {
      error: err instanceof Error ? err.message : String(err),
      executablePath: formData.value.browserPath,
      executableName: formData.value.browserPath?.split(/\/|\\/).pop() ?? ''
    })
  }
}
const handleFeedbackClick = () => {
  gtagRenderer('goto_feedback_for_ba_clicked')
  electron.ipcRenderer.send('send-feed-back-to-github-issue')
}
const handleClickLaunchBrowserDownloader = async () => {
  gtagRenderer('launch_browser_downloader_clicked')
  let downloadedBrowserPath
  try {
    downloadedBrowserPath = await electron.ipcRenderer.invoke('download-browser-with-downloader')
    if (downloadedBrowserPath) {
      selectedEngine.value = 'chromium'
      formData.value.browserPath = downloadedBrowserPath
      detection.value = {
        browser: `Google Chrome for Testing ${EXPECT_CHROMIUM_BUILD_ID}`,
        executablePath: downloadedBrowserPath,
        compatibility: 'managed',
        engine: 'chromium'
      }
      ElMessage({
        message: '浏览器下载成功，可执行文件路径已填入输入框',
        type: 'success',
        grouping: true
      })
      gtagRenderer('browser_downloader_done_with_path')
    } else {
      ElMessage({
        message:
          '浏览器下载成功，但未返回可执行文件路径。请点击自动检测，或手动选择~/.geekgeekrun/cache/chrome文件夹下的文件，或重新下载',
        type: 'success',
        grouping: true
      })
      gtagRenderer('browser_downloader_done_without_path')
    }
  } catch (err) {
    gtagRenderer('browser_downloader_cancelled')
  }
}

const faqMainRef = ref()
onMounted(async () => {
  const [lastBrowser, enginePreference] = await Promise.all([
    ipcRenderer.invoke('get-last-used-and-available-browser'),
    ipcRenderer.invoke('get-playwright-browser-engine')
  ])
  selectedEngine.value =
    enginePreference === 'firefox' || enginePreference === 'webkit' ? enginePreference : 'chromium'
  await refreshEngineStatuses()
  if (
    selectedEngine.value === 'chromium' &&
    lastBrowser?.executablePath &&
    (lastBrowser.engine ?? 'chromium') === 'chromium'
  ) {
    formData.value.browserPath = lastBrowser.executablePath
    detection.value = {
      browser: lastBrowser.browser ?? '',
      executablePath: lastBrowser.executablePath,
      compatibility: lastBrowser.compatibility,
      engine: 'chromium'
    }
  }

  const faqItemEls = faqMainRef?.value?.querySelectorAll(`details`) ?? []
  for (const el of faqItemEls) {
    el.addEventListener('toggle', () => {
      const isOpen = el.open
      gtagRenderer('faq_item_toggled', {
        faqId: el.dataset.faqId,
        isOpen
      })
    })
  }
})
</script>

<style lang="scss" scoped>
a:link,
a:visited,
a:hover,
a:active {
  color: #409eff;
}

.faq-main {
  .faq-item {
    summary {
      padding: 4px 0;
    }
    .faq-answer {
      color: #666;
      margin-left: 12px;
      ul {
        margin-top: 0;
        margin-bottom: 0;
        padding-left: 1em;
      }
    }
  }
}
</style>
