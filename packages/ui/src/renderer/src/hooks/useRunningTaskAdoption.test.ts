import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useTaskManagerStore } from '../store'
import {
  resolveRunRecordId,
  useRunningTaskAdoption,
  type RunningOverlayExposed
} from './useRunningTaskAdoption'

// fake timers 不拦截 microtask：排空 Promise.then 队列（与 store 单测同一套做法）
async function flushMicrotasks() {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve()
  }
}

const invoke = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  invoke.mockReset()
  invoke.mockResolvedValue({ workers: [] })
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function worker(over: Record<string, unknown> = {}) {
  return {
    workerId: 'geekAutoStartWithBossMain',
    taskId: 'task-1',
    ...over
  }
}

async function setup() {
  const store = useTaskManagerStore()
  await flushMicrotasks()
  const runRecordId = ref<number | null>(null)
  const show = vi.fn()
  const hide = vi.fn()
  const overlayRef = ref<RunningOverlayExposed | null>({ show, hide })
  const { runningTask } = useRunningTaskAdoption({
    workerId: 'geekAutoStartWithBossMain',
    runRecordId,
    overlayRef
  })
  return { store, runRecordId, show, hide, overlayRef, runningTask }
}

describe('resolveRunRecordId', () => {
  it('从运行态快照里取 runRecordId，并把 worker 侧的字符串转成数字', () => {
    expect(
      resolveRunRecordId({
        runtimeStorage: {
          stepStatusMapByStepId: {
            'worker-launch': { runRecordId: '42' }
          }
        }
      })
    ).toBe(42)
  })

  it('第一条步骤没有 runRecordId 时继续往后找（此前只看 [0] 会恢复不出来）', () => {
    expect(
      resolveRunRecordId({
        runtimeStorage: {
          stepStatusMapByStepId: {
            'worker-launch': { runRecordId: null },
            'puppeteer-executable-check': { runRecordId: '7' }
          }
        }
      })
    ).toBe(7)
  })

  it('没有快照 / 非法值一律返回 null', () => {
    expect(resolveRunRecordId(null)).toBeNull()
    expect(resolveRunRecordId({})).toBeNull()
    expect(
      resolveRunRecordId({
        runtimeStorage: { stepStatusMapByStepId: { s: { runRecordId: 0 } } }
      })
    ).toBeNull()
    expect(
      resolveRunRecordId({
        runtimeStorage: { stepStatusMapByStepId: { s: { runRecordId: 'abc' } } }
      })
    ).toBeNull()
  })
})

describe('useRunningTaskAdoption', () => {
  it('外部启动的任务出现在轮询里时打开运行遮罩，并恢复 runRecordId', async () => {
    const { store, runRecordId, show } = await setup()

    store.runningTasks = [
      worker({
        runtimeStorage: {
          stepStatusMapByStepId: { 'worker-launch': { runRecordId: '42' } }
        }
      })
    ]
    await nextTick()

    expect(show).toHaveBeenCalledTimes(1)
    expect(runRecordId.value).toBe(42)
  })

  it('同一个 taskId 的重复轮询不会重复打开（否则会把退出态重置回运行中）', async () => {
    const { store, show } = await setup()

    store.runningTasks = [worker()]
    await nextTick()
    store.runningTasks = [worker()]
    await nextTick()
    store.runningTasks = [worker()]
    await nextTick()

    expect(show).toHaveBeenCalledTimes(1)
  })

  it('新的 taskId（新一次运行 / 崩溃重启）会重新打开', async () => {
    const { store, show } = await setup()

    store.runningTasks = [worker({ taskId: 'task-1' })]
    await nextTick()
    store.runningTasks = [worker({ taskId: 'task-2' })]
    await nextTick()

    expect(show).toHaveBeenCalledTimes(2)
  })

  it('其它 worker 的任务不会被接管', async () => {
    const { store, show, runRecordId } = await setup()

    store.runningTasks = [
      worker({
        workerId: 'readNoReplyAutoReminderMain',
        runtimeStorage: {
          stepStatusMapByStepId: { s: { runRecordId: '9' } }
        }
      })
    ]
    await nextTick()

    expect(show).not.toHaveBeenCalled()
    expect(runRecordId.value).toBeNull()
  })

  it('组件尚未挂载（overlayRef 为空）时不开遮罩，挂载后的下一次轮询补上', async () => {
    const { store, overlayRef, show, hide } = await setup()
    overlayRef.value = null

    store.runningTasks = [worker()]
    await nextTick()
    expect(show).not.toHaveBeenCalled()

    overlayRef.value = { show, hide }
    // store 每轮都返回新对象；这里模拟下一轮轮询
    store.runningTasks = [worker()]
    await nextTick()

    expect(show).toHaveBeenCalledTimes(1)
  })

  it('任务消失（退出/被停止）时不主动隐藏：退出态由 worker-exited 呈现', async () => {
    const { store, hide } = await setup()

    store.runningTasks = [worker()]
    await nextTick()
    store.runningTasks = []
    await nextTick()

    expect(hide).not.toHaveBeenCalled()
  })
})
