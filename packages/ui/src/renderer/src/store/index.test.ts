import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useUpdateStore, useTaskManagerStore } from './index'

// 让微任务队列（Promise.then）排空；fake timers 不会拦截 microtask。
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
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useUpdateStore', () => {
  it('初始化时立即调用 check-update 并写入结果', async () => {
    const release = {
      releaseVersion: '9.9.9',
      releasePageUrl: 'u',
      assetUrl: 'a',
      assetName: 'n',
      releaseNote: 'note'
    }
    invoke.mockResolvedValue(release)

    const store = useUpdateStore()
    // invoke 在 setup 中同步触发
    expect(invoke).toHaveBeenCalledWith('check-update')

    await flushMicrotasks()
    expect(store.availableNewRelease).toEqual(release)
  })

  it('check-update 抛错时 availableNewRelease 保持 null', async () => {
    invoke.mockRejectedValue(new Error('network'))
    const store = useUpdateStore()
    await flushMicrotasks()
    expect(store.availableNewRelease).toBeNull()
  })

  it('轮询定时器到点后再次检查更新', async () => {
    invoke.mockResolvedValue(null)
    useUpdateStore()
    await flushMicrotasks()
    expect(invoke).toHaveBeenCalledTimes(1)

    // setInterval(checkUpdate, 30 * 30 * 1000) === 900000ms
    await vi.advanceTimersByTimeAsync(30 * 30 * 1000)
    expect(invoke).toHaveBeenCalledTimes(2)
  })
})

describe('useTaskManagerStore', () => {
  it('初始化时拉取任务列表并写入 workers', async () => {
    invoke.mockResolvedValue({ workers: [{ id: 1 }, { id: 2 }] })
    const store = useTaskManagerStore()
    expect(invoke).toHaveBeenCalledWith('get-task-manager-list')

    await flushMicrotasks()
    expect(store.runningTasks).toEqual([{ id: 1 }, { id: 2 }])
  })

  it('返回结果缺少 workers 时降级为空数组', async () => {
    invoke.mockResolvedValue({})
    const store = useTaskManagerStore()
    await flushMicrotasks()
    expect(store.runningTasks).toEqual([])
  })

  it('暴露的 getRunningTasks 为节流函数，可手动触发刷新', async () => {
    invoke.mockResolvedValue({ workers: [{ id: 'x' }] })
    const store = useTaskManagerStore()
    await flushMicrotasks()
    invoke.mockClear()

    // 节流窗口（2000ms）过后再次调用应重新拉取
    await vi.advanceTimersByTimeAsync(2000)
    await store.getRunningTasks()
    await flushMicrotasks()
    expect(invoke).toHaveBeenCalledWith('get-task-manager-list')
  })
})
