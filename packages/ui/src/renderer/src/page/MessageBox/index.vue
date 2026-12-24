<template>
  <div class="messagebox">
    <div class="messagebox__inner">
      <div class="messagebox__content">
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
      </div>
      <div class="messagebox__buttons">
        <button
          v-for="(btn, i) in buttonsToRender"
          :key="btn"
          :class="['messagebox__btn', i === 0 ? 'messagebox__btn--primary' : '']"
          @click="handleClose(i)"
        >
          {{ buttonLabel(btn, i) }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

interface MessageBoxParams {
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  message: string
  detail?: string
  buttons?: string[]
  /** 第一个按钮上的倒计时（ms）：到点自动选它。见主进程 `MessageBoxParams` */
  autoSelectMs?: number
}

const params = ref<MessageBoxParams | null>(null)

/**
 * 默认按钮的剩余倒计时（ms）。
 *
 * 它同时是「退避重启的倒计时」：到 0 就按默认项（第一个按钮）关闭窗口，
 * 调用方据此继续运行。用户提前点任一按钮则撤销计时。
 */
const remainingMs = ref(0)
let countdownTimer: ReturnType<typeof setInterval> | null = null

function stopCountdown() {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
}

onMounted(async () => {
  // 主进程通过 preload 暴露的 API 注入参数
  params.value = await window.api.getMessageBoxParams()

  const autoSelectMs = Number(params.value?.autoSelectMs)
  if (Number.isFinite(autoSelectMs) && autoSelectMs > 0) {
    remainingMs.value = autoSelectMs
    countdownTimer = setInterval(() => {
      remainingMs.value -= 200
      if (remainingMs.value <= 0) {
        remainingMs.value = 0
        stopCountdown()
        // 倒计时结束 = 选中默认项，与用户点击第一个按钮等价
        handleClose(0)
      }
    }, 200)
  }
})

onUnmounted(stopCountdown)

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
  stopCountdown()
  window.electron.ipcRenderer.send('messagebox:close', index)
}

/** 第一个按钮（默认项）后面挂倒计时；其余按钮原样显示 */
function buttonLabel(label: string, index: number): string {
  if (index !== 0 || remainingMs.value <= 0) {
    return label
  }
  return `${label}（${Math.ceil(remainingMs.value / 1000)}s）`
}
</script>

<style scoped>
.messagebox {
  --messagebox-bg: #fff;
  --messagebox-text: #333;
  --messagebox-detail: #888;
  --messagebox-divider: #eee;
  --messagebox-btn-bg: #e0e0e0;
  --messagebox-btn-hover-bg: #d0d0d0;
  --messagebox-btn-text: #333;
  --messagebox-error-bg: #fee;
  --messagebox-error-color: #c33;
  --messagebox-warning-bg: #fff8e1;
  --messagebox-warning-color: #f57c00;
  --messagebox-info-bg: #e3f2fd;
  --messagebox-info-color: #1976d2;
  --messagebox-question-bg: #ede7f6;
  --messagebox-question-color: #7b1fa2;
  --messagebox-none-bg: #eee;
  --messagebox-none-color: #666;
  width: 100%;
  height: 100%;
  display: block;
  overflow: auto;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  background: var(--messagebox-bg);
}

/*
 * 页面本身就是对话框：内容铺满整窗，不额外套灰底卡片。
 *
 * 骨架必须是**纵向**的：图标 + 正文一行，按钮单独一行，并贴住窗口底部。
 * 内容不足时留白落在正文与按钮之间；内容超高时由外层滚动，不裁切。
 */
.messagebox__inner {
  margin: 0;
  width: 100%;
  min-height: 100%;
  box-sizing: border-box;
  padding: 24px 20px 16px;
  background: var(--messagebox-bg);
  display: flex;
  flex-direction: column;
}

.messagebox__content {
  display: flex;
  gap: 16px;
  align-items: flex-start;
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
  background: var(--messagebox-error-bg);
  color: var(--messagebox-error-color);
}

.messagebox__icon--warning {
  background: var(--messagebox-warning-bg);
  color: var(--messagebox-warning-color);
}

.messagebox__icon--info {
  background: var(--messagebox-info-bg);
  color: var(--messagebox-info-color);
}

.messagebox__icon--question {
  background: var(--messagebox-question-bg);
  color: var(--messagebox-question-color);
}

.messagebox__icon--none {
  background: var(--messagebox-none-bg);
  color: var(--messagebox-none-color);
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
  color: var(--messagebox-text);
  line-height: 1.5;
  margin-bottom: 6px;
}

.messagebox__detail {
  font-size: 12px;
  color: var(--messagebox-detail);
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.messagebox__buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  margin-top: auto;
  border-top: 1px solid var(--messagebox-divider);
}

.messagebox__btn {
  flex: 0 0 auto;
  white-space: nowrap;
  padding: 6px 20px;
  border: none;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;
  background: var(--messagebox-btn-bg);
  color: var(--messagebox-btn-text);
  transition: background 0.15s;
}

.messagebox__btn:hover {
  background: var(--messagebox-btn-hover-bg);
}

.messagebox__btn--primary {
  background: #1890ff;
  color: #fff;
}

.messagebox__btn--primary:hover {
  background: #40a9ff;
}
</style>

<style>
/* 页面样式是 scoped 的，这里用全局选择器覆盖 MessageBox 的局部变量 */
html.dark .messagebox {
  --messagebox-bg: var(--el-bg-color);
  --messagebox-text: var(--el-text-color-primary);
  --messagebox-detail: var(--el-text-color-secondary);
  --messagebox-divider: var(--el-border-color-lighter);
  --messagebox-btn-bg: var(--el-fill-color-dark);
  --messagebox-btn-hover-bg: var(--el-fill-color-darker);
  --messagebox-btn-text: var(--el-text-color-primary);
  --messagebox-error-bg: var(--el-color-danger-light-9);
  --messagebox-error-color: var(--el-color-danger);
  --messagebox-warning-bg: var(--el-color-warning-light-9);
  --messagebox-warning-color: var(--el-color-warning);
  --messagebox-info-bg: var(--el-color-primary-light-9);
  --messagebox-info-color: var(--el-color-primary);
  --messagebox-question-bg: var(--el-color-primary-light-9);
  --messagebox-question-color: var(--el-color-primary);
  --messagebox-none-bg: var(--el-fill-color);
  --messagebox-none-color: var(--el-text-color-secondary);
}
</style>
