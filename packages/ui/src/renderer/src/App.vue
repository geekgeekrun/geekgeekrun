<template>
  <el-config-provider :locale="zhCn">
    <Suspense>
      <RouterView />
    </Suspense>
    <!--
      向导窗口打开期间，父窗口不接收交互：点击只把焦点交还向导，
      不触发父页面按钮。用遮罩而不是 setIgnoreMouseEvents，避免点击穿透到后方窗口。
    -->
    <div
      v-if="modalParentInputBlocked"
      class="oobe-parent-blocker"
      data-testid="modal-parent-blocker"
      aria-hidden="true"
      @pointerdown.prevent.stop="focusModalChildWindow"
      @mousedown.prevent.stop
      @mouseup.prevent.stop
      @click.prevent.stop
      @dblclick.prevent.stop
      @contextmenu.prevent.stop
      @wheel.prevent.stop
      @touchstart.prevent.stop
      @touchend.prevent.stop
    ></div>
  </el-config-provider>
</template>

<script setup lang="ts">
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/dist/locale/zh-cn.mjs'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { gtagRenderer } from './utils/gtag'

const modalParentInputBlocked = ref(false)
let stopListeningParentInputBlocked: (() => void) | null = null

function focusModalChildWindow(): void {
  void window.api.modalChild.focus()
}

gtagRenderer('app_component_before_create')
onMounted(() => {
  gtagRenderer('app_component_mounted')
  stopListeningParentInputBlocked = window.api.modalChild.onParentInputBlocked((blocked) => {
    modalParentInputBlocked.value = blocked
  })
})
onBeforeUnmount(() => {
  stopListeningParentInputBlocked?.()
  stopListeningParentInputBlocked = null
})
</script>

<style scoped>
.oobe-parent-blocker {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: transparent;
  cursor: default;
}
</style>
