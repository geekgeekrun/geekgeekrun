<template>
  <div class="llm-config-page">
    <div class="main-wrapper">
      <main>
        <div class="mt1em mb1em">
          <div class="flex flex-items-center flex-justify-between">
            <div>大语言模型设置</div>
            <el-dropdown
              @command="
                (item) => {
                  gtagRenderer('provider_url_for_secret_clicked', {
                    name: item.name
                  })
                  openExternalLink(item.url)
                }
              "
            >
              <el-button size="small"
                >获取 API Secret <el-icon class="el-icon--right"><arrow-down /></el-icon
              ></el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="item in providerList" :key="item.name" :command="item">{{
                    item.name
                  }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>
        <el-alert type="info" :closable="false" mb20px line-height-1.25em>
          <ul pl16px m0>
            <li>
              请确保当前服务商提供的模型支持<a
                :style="{
                  color: 'var(--el-color-primary)'
                }"
                href="javascript:void(0)"
                @click.prevent="
                  () => {
                    gtagRenderer('chat_completion_intro_doc_link_clicked')
                    openExternalLink(
                      'https://api-docs.deepseek.com/zh-cn/api/create-chat-completion'
                    )
                  }
                "
                >对话补全</a
              >且兼容
              <a
                :style="{
                  color: 'var(--el-color-primary)'
                }"
                href="javascript:void(0)"
                @click.prevent="
                  () => {
                    gtagRenderer('openai_sdk_intro_doc_link_clicked')
                    openExternalLink('https://www.npmjs.com/package/openai')
                  }
                "
                >OpenAI SDK</a
              >
            </li>
            <li>
              <b class="color-red">支持推理模型</b>（例如 DeepSeek-R1、OpenAI o 系列 /
              GPT-5）；思考过程也会消耗模型额度
            </li>
            <li>
              OpenAI o 系列 / GPT-5 可设置「深度思考强度」；DeepSeek-R1
              自动思考，无需设置。服务商特有参数可写在
              <code>llm.json</code> 的 <code>_extra</code> 中（如 Qwen 的
              <code>enable_thinking</code>）。
            </li>
            <li>
              请自行确保您所接入的服务商能够保护您的隐私。<b class="color-red"
                >此处所列举“服务商-模型”由第三方提供，仅供配置参考，本程序不能保证它们能够合法使用您的数据，不表示本程序认可相关模型</b
              >
            </li>
          </ul>
        </el-alert>
        <el-form
          ref="formRef"
          :model="formContentForElForm"
          :rules="formRulesForElForm"
          label-position="top"
          class="llm-config-form"
          :validate-on-rule-change="false"
        >
          <div v-for="(conf, index) in formContent" :key="conf.id" class="flex gap12px">
            <div
              :style="{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
                height: 'fit-content',
                marginTop: '10px'
              }"
            >
              <template v-if="formContent.length > 1">
                <el-button
                  :disabled="index <= 0"
                  style="margin: 0"
                  circle
                  size="small"
                  :icon="ArrowUp"
                  @click="moveConfigUp(index)"
                />
                <el-button
                  :disabled="index >= formContent.length - 1"
                  style="margin: 0"
                  circle
                  size="small"
                  :icon="ArrowDown"
                  @click="moveConfigDown(index)"
                />
                <el-button
                  style="margin: 0"
                  circle
                  size="small"
                  :icon="Delete"
                  @click="removeConfig(index)"
                />
              </template>
              <el-tooltip content="测试当前配置" placement="right">
                <el-button
                  style="margin: 0"
                  circle
                  size="small"
                  :icon="Connection"
                  :loading="testingConfigId === conf.id"
                  :disabled="Boolean(testingConfigId) && testingConfigId !== conf.id"
                  aria-label="测试连接"
                  @click="testConfig(index)"
                />
              </el-tooltip>
            </div>
            <div class="w-full">
              <el-form-item :prop="`${index}_providerCompleteApiUrl`">
                <div
                  class="el-form-item__label flex-items-center flex-justify-between w-full pr0px"
                  :style="{ display: 'flex' }"
                >
                  <div>服务提供商 Base URL</div>
                  <el-dropdown @command="(item) => handlePresetClick(item, index)">
                    <el-button size="small"
                      >配置模板 <el-icon class="el-icon--right"><arrow-down /></el-icon
                    ></el-button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item
                          v-for="item in llmPresetList"
                          :key="item.name"
                          :command="item"
                          >{{ item.name }}</el-dropdown-item
                        >
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
                <el-input
                  ref="firstInputRefList"
                  v-model="conf.providerCompleteApiUrl"
                  :autosize="{
                    minRows: 10,
                    maxRows: 10
                  }"
                  font-size-12px
                ></el-input>
              </el-form-item>
              <div
                v-if="testResults[conf.id]"
                class="llm-config-test-result"
                :class="testResults[conf.id].ok ? 'is-success' : 'is-error'"
              >
                <el-icon>
                  <component :is="testResults[conf.id].ok ? CircleCheckFilled : WarningFilled" />
                </el-icon>
                <span>{{ testResults[conf.id].message }}</span>
              </div>
              <el-form-item prop="model" label="要使用的模型（model参数）">
                <el-input
                  v-model="conf.model"
                  :autosize="{
                    minRows: 10,
                    maxRows: 10
                  }"
                  font-size-12px
                ></el-input>
              </el-form-item>
              <el-form-item prop="reasoningEffort" label="深度思考强度（仅推理模型）">
                <el-select v-model="conf.reasoningEffort" clearable placeholder="不设置">
                  <el-option label="低" value="low" />
                  <el-option label="中" value="medium" />
                  <el-option label="高" value="high" />
                </el-select>
                <div class="color-#999 font-size-12px mt4px">
                  OpenAI o 系列 / GPT-5 可设置；DeepSeek-R1 自动思考，留空即可。
                </div>
              </el-form-item>
              <el-form-item prop="explanationMaxTokens" label="解读最大输出 token">
                <el-input-number
                  v-model="conf.explanationMaxTokens"
                  :min="256"
                  :max="32768"
                  :step="256"
                  :precision="0"
                  controls-position="right"
                />
                <div class="color-#999 font-size-12px mt4px">
                  仅用于「筛选条件解读」；默认 4096，DeepSeek 官网预设 8192。
                </div>
              </el-form-item>
              <el-form-item prop="providerApiSecret" label="从服务提供商处获取的 API Secret">
                <el-input
                  v-model="conf.providerApiSecret"
                  :autosize="{
                    minRows: 10,
                    maxRows: 10
                  }"
                  font-size-12px
                ></el-input>
              </el-form-item>
              <div class="serve-weight-config">
                <div class="flex">
                  <el-form-item prop="enabled">
                    <div class="el-form-item__label">启用</div>
                    <el-checkbox
                      v-if="formContent.length > 1"
                      v-model="conf.enabled"
                      font-size-12px
                      @click="
                        nextTick(() =>
                          gtagRenderer('model_enable_status_changed', { enabled: conf.enabled })
                        )
                      "
                    ></el-checkbox>
                    <el-checkbox v-else :model-value="true" font-size-12px disabled />
                  </el-form-item>
                  <el-form-item prop="serveWeight" class="ml40px">
                    <div class="el-form-item__label">权重</div>
                    <el-input-number
                      v-if="formContent.length > 1"
                      v-model="conf.serveWeight"
                      :min="1"
                      :max="100"
                      :step="1"
                      step-strictly
                      :precision="0"
                      font-size-12px
                      placeholder="1 ~ 100"
                      @change="
                        (new_val, old_val) => {
                          gtagRenderer('serve_weight_changed', { new_val, old_val })
                        }
                      "
                    ></el-input-number>
                    <el-input-number
                      v-else
                      font-size-12px
                      :model-value="SINGLE_ITEM_DEFAULT_SERVE_WEIGHT"
                      disabled
                    />
                  </el-form-item>
                </div>
              </div>
              <div
                v-if="index !== formContent.length - 1"
                class="mt6px mb20px h1px"
                style="background-color: var(--el-border-color-light)"
              />
            </div>
          </div>
        </el-form>
      </main>
    </div>
    <footer pt10px pb10px flex flex-justify-center>
      <div w480px flex flex-justify-between>
        <div>
          <el-button font-size-12px type="text" @click="addConfig"
            >添加备用模型<span v-if="formContent.length <= 1">，以生成更随机的内容</span></el-button
          >
        </div>
        <div>
          <el-button @click="handleCancel">取消</el-button>
          <el-button type="primary" @click="handleSubmit">确定</el-button>
        </div>
      </div>
    </footer>
  </div>
</template>

<script lang="ts" setup>
import {
  ElForm,
  ElDropdown,
  ElDropdownMenu,
  ElDropdownItem,
  ElIcon,
  ElButton,
  ElInput,
  ElSelect,
  ElOption,
  ElMessage
} from 'element-plus'
import {
  ArrowUp,
  ArrowDown,
  CircleCheckFilled,
  Connection,
  Delete,
  WarningFilled
} from '@element-plus/icons-vue'
import { ref, onMounted, watch, nextTick, computed } from 'vue'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { SINGLE_ITEM_DEFAULT_SERVE_WEIGHT } from '../../../../common/constant'
import { v4 as uuid } from 'uuid'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import {
  LLM_PRESET_LIST as llmPresetList,
  LLM_PROVIDER_LIST as providerList
} from '@renderer/features/llm-config/presets'
interface LlmConfigItem {
  id: string
  providerCompleteApiUrl: string
  providerApiSecret: string
  model: string
  /** OpenAI 推理模型的 reasoning_effort；空串表示不设置 */
  reasoningEffort?: string
  /** 仅用于「筛选条件解读」；缺省 4096 */
  explanationMaxTokens?: number
  serveWeight: number
  enabled: true
  /** 服务商特有请求参数，原样合并进请求体 */
  _extra?: Record<string, unknown>
}

const gtagRenderer = (name, params?: object) => {
  return baseGtagRenderer(name, {
    scene: 'llm-config',
    ...params
  })
}

function getNewConfigItem(): LlmConfigItem {
  return {
    id: uuid(),
    providerCompleteApiUrl: '',
    providerApiSecret: '',
    model: '',
    reasoningEffort: '',
    explanationMaxTokens: 4096,
    serveWeight: 10,
    enabled: true,
    _extra: {}
  }
}
const formRef = ref<InstanceType<typeof ElForm>>()
const formContent = ref<LlmConfigItem[]>([getNewConfigItem()])
const testingConfigId = ref<string | null>(null)
const testResults = ref<Record<string, { ok: boolean; message: string }>>({})

function applyTestResult(id: string, result: { ok: boolean; message: string }): void {
  testResults.value = { ...testResults.value, [id]: result }
  if (result.ok) {
    ElMessage.success({ message: result.message, grouping: true })
  } else {
    ElMessage.error({ message: result.message, grouping: true, duration: 8000 })
  }
}

async function testConfig(index: number): Promise<void> {
  const conf = formContent.value[index]
  if (!conf || testingConfigId.value) return
  const url = conf.providerCompleteApiUrl.trim()
  if (!/^https?:\/\//i.test(url) || !conf.model.trim()) {
    applyTestResult(conf.id, { ok: false, message: '请先填写合法的 Base URL 与模型名称' })
    return
  }
  testingConfigId.value = conf.id
  const next = { ...testResults.value }
  delete next[conf.id]
  testResults.value = next
  gtagRenderer('test_connection_clicked', { config_index: index })
  try {
    const result = await electron.ipcRenderer.invoke(
      'llm-config:test',
      JSON.parse(JSON.stringify(conf))
    )
    applyTestResult(
      conf.id,
      result && typeof result === 'object'
        ? { ok: result.ok === true, message: String(result.message ?? '') }
        : { ok: false, message: '测试返回为空' }
    )
  } catch (err) {
    applyTestResult(conf.id, {
      ok: false,
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    testingConfigId.value = null
  }
}

const formContentForElForm = computed(() => {
  const valueMap = {}
  formContent.value.forEach((configItem, i) => {
    valueMap[`${i}_providerCompleteApiUrl`] = configItem.providerCompleteApiUrl
  })
  return valueMap
})
const formRulesForElForm = computed(() => {
  const valueMap = {}
  formContent.value.forEach((_, i) => {
    valueMap[`${i}_providerCompleteApiUrl`] = [
      {
        required: true,
        message: '请输入服务提供商 Base URL'
      },
      {
        trigger: 'blur',
        validator(_, value, cb) {
          try {
            new URL(value?.trim())
          } catch (err) {
            cb(`URL 格式无效，请重新输入`)
          }
          if (/^http(s)?:\/\//.test(value)) {
            cb()
            return
          }
          cb(`服务提供商 Base URL 无效，请重新输入`)
        }
      }
    ]
  })
  return valueMap
})

const handleCancel = () => {
  gtagRenderer('cancel_clicked')
  electron.ipcRenderer.send('close-llm-config')
  gtagRenderer('cancel_done')
}

const handleSubmit = async () => {
  gtagRenderer('submit_clicked', { llm_config_length: formContent.value.length })
  formContent.value.forEach((conf) => {
    const value = Number(conf.explanationMaxTokens)
    conf.explanationMaxTokens = Number.isFinite(value) && value > 0 ? Math.round(value) : 4096
  })
  await formRef.value?.validate()
  if (!formContent.value.length) {
    gtagRenderer('empty_model_list')
    ElMessage.warning({
      message: '可选模型列表为空，请出现填写'
    })
    formContent.value = [getNewConfigItem()]
    return
  } else if (formContent.value.length > 1) {
    const firstEnabledModel = formContent.value.find((it) => it.enabled)
    if (!firstEnabledModel) {
      gtagRenderer('no_enabled_model_find_in_model_list')
      ElMessage.warning({
        dangerouslyUseHTMLString: true,
        grouping: true,
        message: '<div style="white-space: nowrap">所有模型均被禁用；请至少启用一个模型</div>'
      })
      return
    }
  }
  electron.ipcRenderer.invoke('save-llm-config', JSON.parse(JSON.stringify(formContent.value)))
  gtagRenderer('submit_done')
}

onMounted(async () => {
  const savedFileContent = (await electron.ipcRenderer.invoke('fetch-config-file-content'))
    ?.config?.['llm.json']
  if (!savedFileContent?.length) {
    return
  }
  const defaults = getNewConfigItem()
  const keyOfItem = Object.keys(defaults)
  formContent.value = savedFileContent.map((it) => {
    const conf: any = {}
    for (const k of keyOfItem) {
      if (k === 'id') continue
      conf[k] = it[k] ?? defaults[k]
    }
    conf.id = it.id || uuid()
    return conf
  })
})

function handlePresetClick(selected: (typeof llmPresetList)[number], index) {
  gtagRenderer('model_preset_clicked', {
    name: selected.name
  })
  for (const k of Object.keys(formContent.value[index])) {
    formContent.value[index][k] = selected.config[k]
  }
  if (!formContent.value[index].id) {
    formContent.value[index].id = uuid()
  }
}

const firstInputRefList = ref<InstanceType<typeof ElInput>[]>([])
function addConfig() {
  gtagRenderer('new_config_item_added', { config_list_length_before_add: formContent.value.length })
  formContent.value.push(getNewConfigItem())
  nextTick(() => {
    firstInputRefList.value[firstInputRefList.value.length - 1]?.focus()
  })
}
function moveConfigUp(index) {
  ;[formContent.value[index], formContent.value[index - 1]] = [
    formContent.value[index - 1],
    formContent.value[index]
  ]
  gtagRenderer('config_item_moved_up')
}

function moveConfigDown(index) {
  ;[formContent.value[index], formContent.value[index + 1]] = [
    formContent.value[index + 1],
    formContent.value[index]
  ]
  gtagRenderer('config_item_moved_down')
}

function removeConfig(index) {
  formContent.value.splice(index, 1)
  gtagRenderer('config_item_removed')
}

watch(
  () => formContent.value.length,
  async (nVal) => {
    await sleep(100)
    if (nVal <= 1) {
      electron.ipcRenderer.send('update-window-size', {
        width: window.innerWidth,
        height: 576
      })
    } else {
      electron.ipcRenderer.send('update-window-size', {
        width: window.innerWidth,
        height: 730
      })
    }
  },
  {
    immediate: true
  }
)
const openExternalLink = (url) => {
  electron.ipcRenderer.send('open-external-link', url)
}

// function handleTestAvailability() {}
</script>

<style lang="scss" scoped>
.llm-config-page {
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100vh;
  .main-wrapper {
    flex: 1;
    overflow: auto;
    main {
      margin: 0 auto;
      max-width: 480px;
    }
  }
  footer {
    background-color: var(--el-fill-color-light);
  }
}

.llm-config-test-result {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 4px 0 10px;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-word;

  &.is-success {
    color: #178f63;
  }

  &.is-error {
    color: #d4564f;
  }
}
</style>

<style lang="scss">
.llm-config-form.el-form {
  .el-form-item__error--inline {
    margin-left: 0;
    margin-top: 10px;
  }
  .serve-weight-config {
    display: flex;
    justify-content: space-between;
    .el-form-item__label {
      margin-bottom: 0;
    }
    .el-form-item__content {
      display: flex;
      flex-wrap: nowrap;
    }
  }
}
</style>
