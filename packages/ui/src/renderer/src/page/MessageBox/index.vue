<template>
  <div class="messagebox">
    <div class="messagebox__inner">
      <div class="messagebox__icon" :class="iconClass">
        <span v-if="params?.type === 'error'" class="icon-cross">✕</span>
        <span v-else-if="params?.type === 'warning'" class="icon-warn">!</span>
        <span v-else-if="params?.type === 'info'" class="icon-info">i</span>
        <span v-else class="icon-question">?</span>
      </div>
      <div class="messagebox__body">
        <div class="messagebox__message">{{ params?.message }}</div>
        <div v-if="params?.detail" class="messagebox__detail">{{ params.detail }}</div>
      </div>
      <div class="messagebox__buttons">
        <button
          v-for="(btn, i) in buttonsToRender"
          :key="btn"
          :class="['messagebox__btn', i === 0 ? 'messagebox__btn--primary' : '']"
          @click="handleClose(i)"
        >
          {{ btn }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

interface MessageBoxParams {
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  message: string
  detail?: string
  buttons?: string[]
}

const params = ref<MessageBoxParams | null>(null)

onMounted(async () => {
  // 主进程通过 preload 暴露的 API 注入参数
  params.value = await window.api.getMessageBoxParams()
})

const iconClass = computed(() => {
  switch (params.value?.type) {
    case 'error':
      return 'messagebox__icon--error'
    case 'warning':
      return 'messagebox__icon--warning'
    case 'info':
      return 'messagebox__icon--info'
    case 'question':
      return 'messagebox__icon--question'
    default:
      return 'messagebox__icon--none'
  }
})

const buttonsToRender = computed(() => {
  const buttons = params.value?.buttons
  if (buttons && buttons.length > 0) return buttons
  return ['确定']
})

function handleClose(index: number = 0) {
  window.electron.ipcRenderer.send('messagebox:close', index)
}
</script>

<style scoped>
.messagebox {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  background: #f5f5f5;
}

.messagebox__inner {
  width: 420px;
  padding: 24px 20px 16px;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  display: flex;
  gap: 16px;
}

.messagebox__icon {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: bold;
  font-size: 20px;
  flex-shrink: 0;
  align-self: flex-start;
  margin-top: 2px;
}

.messagebox__icon--error {
  background: #fee;
  color: #c33;
}

.messagebox__icon--warning {
  background: #fff8e1;
  color: #f57c00;
}

.messagebox__icon--info {
  background: #e3f2fd;
  color: #1976d2;
}

.messagebox__icon--question {
  background: #ede7f6;
  color: #7b1fa2;
}

.messagebox__icon--none {
  background: #eee;
  color: #666;
}

.icon-cross {
  line-height: 1;
}
.icon-warn,
.icon-info,
.icon-question {
  line-height: 1;
}

.messagebox__body {
  flex: 1;
  min-width: 0;
}

.messagebox__message {
  font-size: 14px;
  font-weight: 500;
  color: #333;
  line-height: 1.5;
  margin-bottom: 6px;
}

.messagebox__detail {
  font-size: 12px;
  color: #888;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.messagebox__buttons {
  display: flex;
  justify-content: flex-end;
  padding-top: 12px;
  margin-top: 12px;
  border-top: 1px solid #eee;
}

.messagebox__btn {
  padding: 6px 20px;
  border: none;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;
  background: #e0e0e0;
  color: #333;
  transition: background 0.15s;
}

.messagebox__btn:hover {
  background: #d0d0d0;
}

.messagebox__btn--primary {
  background: #1890ff;
  color: #fff;
}

.messagebox__btn--primary:hover {
  background: #40a9ff;
}
</style>
