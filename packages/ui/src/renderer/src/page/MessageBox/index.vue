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
  width: 100%;
  height: 100%;
  display: flex;
  overflow: auto;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  background: #f5f5f5;
}

/*
 * 骨架必须是**纵向**的：图标 + 正文一行，按钮单独一行。
 *
 * 原先这里是 `display: flex`（横向）而三个子元素是图标 / 正文 / 按钮——它们被当成
 * 三列排在一行里，正文被挤成窄窄一条，按钮则被 align-items 拉伸成满高的大方块，
 * 还撑出横竖两条滚动条。短消息时只是看着怪，长文案 + 两个按钮时整窗都不可读。
 *
 * 用 `margin: auto` 而不是 `justify-content: center` 居中：内容比窗口高时，
 * 前者仍能滚动到顶部，后者会把溢出部分裁掉。
 */
.messagebox__inner {
  margin: auto;
  width: 420px;
  box-sizing: border-box;
  padding: 24px 20px 16px;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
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
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  margin-top: 12px;
  border-top: 1px solid #eee;
}

.messagebox__btn {
  flex: 0 0 auto;
  white-space: nowrap;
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
