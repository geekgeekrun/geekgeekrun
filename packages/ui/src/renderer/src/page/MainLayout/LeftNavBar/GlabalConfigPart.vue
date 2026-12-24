<template>
  <div class="group-item">
    <div class="group-title">全局设置</div>
    <div flex flex-col class="link-list">
      <a
        href="javascript:void(0)"
        data-testid="open-oobe-wizard"
        @click="handleClickOnboardingWizard"
      >
        配置向导<TopRight w-1em h-1em mr10px />
      </a>
      <a href="javascript:void(0)" @click="handleClickBrowserSetting">
        编辑浏览器偏好<TopRight w-1em h-1em mr10px />
      </a>
      <a href="javascript:void(0)" @click="handleClickConfigLlm">
        配置大语言模型
        <div>
          <el-tooltip
            placement="right"
            :enterable="false"
            @show="gtagRenderer('tooltip_show_for_rnrr_entry')"
          >
            <template #content>
              <div class="font-size-12px">
                支持
                <span
                  class="pl6px pr6px pt4px pb2px color-white border-rd-full font-size-0.8em"
                  style="background-color: #3c4efd"
                  >DeepSeek-V3</span
                >
                <span
                  class="ml4px pl6px pr6px pt4px pb2px border-rd-full font-size-0.8em"
                  style="background-color: var(--el-bg-color); color: var(--el-text-color-primary)"
                  >GPT-4o mini</span
                >
                <span
                  class="ml4px pl6px pr6px pt4px pb2px color-white border-rd-full font-size-0.8em"
                  style="background-color: #462ac4"
                  >Qwen2.5</span
                >
                模型<br />支持多个“服务商-模型”组合按权重搭配使用
              </div>
            </template>
            <QuestionFilled w-1em h-1em mr10px />
          </el-tooltip>
          <TopRight w-1em h-1em mr10px />
        </div>
      </a>
      <a href="javascript:void(0)" @click="handleClickSkillInstaller">
        Skill 安装管理
        <span v-if="skillInstallerStore.hasUpdate" class="skill-new-badge">NEW</span>
        <TopRight w-1em h-1em mr10px />
      </a>
      <a href="javascript:void(0)" @click="handleClickResumeMaintenance">
        简历维护<TopRight w-1em h-1em mr10px />
      </a>
      <!-- 开机自启：**入口暂时隐藏**（v-if="false"），功能与 IPC 均保留，恢复只需去掉 v-if。
           不可用时的设计是禁用而不是隐藏——用户需要知道"这里有这个功能，
           只是当前环境设不了"，以及为什么 -->
      <el-tooltip
        v-if="false"
        placement="right"
        :disabled="autostart.available"
        :content="autostart.unavailableReason ?? ''"
      >
        <a
          href="javascript:void(0)"
          :class="{ 'is-disabled': !autostart.available }"
          @click="handleToggleAutostart"
        >
          开机自动启动
          <el-switch
            :model-value="autostart.enabled"
            :disabled="!autostart.available"
            size="small"
            @click.stop="handleToggleAutostart"
          />
        </a>
      </el-tooltip>
      <RouterLink to="./OtherSettings">其他设置</RouterLink>
    </div>
    <SkillInstallerDialog v-model="skillInstallerVisible" />
  </div>
</template>

<script lang="ts" setup>
import { onMounted, ref } from 'vue'
import { gtagRenderer } from '@renderer/utils/gtag'
import { ElMessage } from 'element-plus'
import { TopRight, QuestionFilled } from '@element-plus/icons-vue'
import { useSkillInstallerStore } from '@renderer/features/SkillInstaller/store'
import SkillInstallerDialog from '@renderer/features/SkillInstaller/index.vue'

const skillInstallerStore = useSkillInstallerStore()
const skillInstallerVisible = ref(false)
void skillInstallerStore.scan()

async function handleClickOnboardingWizard() {
  gtagRenderer('oobe_restart_clicked')
  try {
    const result = await window.api.oobe.openWizard()
    if (result?.completed) {
      ElMessage.success({ message: '配置已更新', grouping: true })
    }
  } catch (err) {
    ElMessage.error({
      message: `打开配置向导失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  }
}

function handleClickSkillInstaller() {
  gtagRenderer('open_skill_installer_clicked')
  skillInstallerVisible.value = true
}

/**
 * 开机自启。
 *
 * 状态一律以主进程回读的**系统实际状态**为准，不做乐观更新——开发态与受管设备上
 * 系统可能根本不允许设置，乐观更新会让界面显示"已开启"而实际没有。
 */
const autostart = ref<{ enabled: boolean; available: boolean; unavailableReason: string | null }>({
  enabled: false,
  available: false,
  unavailableReason: null
})

onMounted(async () => {
  try {
    autostart.value = await api.autostart.get()
  } catch (err) {
    console.log(err)
  }
})

const handleToggleAutostart = async () => {
  if (!autostart.value.available) return
  const next = !autostart.value.enabled
  gtagRenderer('autostart_toggled', { enabled: String(next) })
  try {
    autostart.value = await api.autostart.set(next)
    if (autostart.value.enabled === next) {
      ElMessage({ type: 'success', message: next ? '已设为开机自动启动' : '已取消开机自动启动' })
    } else {
      ElMessage({ type: 'warning', message: autostart.value.unavailableReason ?? '系统未接受该设置' })
    }
  } catch (err) {
    console.log(err)
  }
}

const handleClickBrowserSetting = async () => {
  gtagRenderer('browser_setting_clicked')
  try {
    await electron.ipcRenderer.invoke('config-with-browser-assistant')
    ElMessage({
      type: 'success',
      message: '浏览器偏好保存成功'
    })
  } catch {
    //
  }
}

const handleClickConfigLlm = async () => {
  gtagRenderer('config_llm_clicked')
  try {
    await electron.ipcRenderer.invoke('llm-config')
  } catch (err) {
    console.log(err)
  }
}

const handleClickResumeMaintenance = async () => {
  gtagRenderer('resume_maintenance_clicked')
  try {
    await electron.ipcRenderer.invoke('resume-edit')
  } catch (err) {
    // 用户关闭维护窗口时 reject，不需要提示
    console.log(err)
  }
}

</script>

<style scoped lang="scss" src="./style.scss"></style>
