import { defineStore } from 'pinia'
import { NewReleaseInfo } from '../../../common/types/update'
import { ref } from 'vue'
import { throttle } from 'lodash'

export const useUpdateStore = defineStore('update', () => {
  const availableNewRelease = ref<NewReleaseInfo | null>(null)

  async function checkUpdate() {
    let result: NewReleaseInfo | null = null
    try {
      result = (await electron.ipcRenderer.invoke('check-update')) as NewReleaseInfo | null
    } catch {
      //
    }
    availableNewRelease.value = result
  }
  checkUpdate()
  // 15 分钟。
  //
  // 原写法是 `30 * 30 * 1000`——算出来同样是 900000ms，但 `30 * 30` 这个写法反常，
  // 让人无法判断作者是想写 15 分钟、还是把 `30 * 60 * 1000`（30 分钟）打错了（KI-4）。
  // 这里**不改变行为**，只把它写成一眼能读懂的形式：若期望值确为 30 分钟，
  // 把下面的 15 改成 30 即可，改动一目了然。
  setInterval(checkUpdate, 15 * 60 * 1000)
  return { availableNewRelease }
})

export const useTaskManagerStore = defineStore('taskManager', () => {
  const runningTasks = ref<unknown[]>([])
  async function getRunningTasks() {
    // 与相邻的 checkUpdate 一致地吞掉异常。
    //
    // 这个函数由一个模块级 setInterval 每 2 秒驱动，而它直接解引用全局 `electron`。
    // 在渲染层单测里，环境拆除之后定时器仍可能再触发一次，于是
    // `electron is not defined` 变成 **unhandled rejection**，把整轮测试判失败
    // （checkUpdate 有 try/catch 所以从没暴露过，两者本该一致）。
    // 运行期同理：一次 IPC 失败不该升级成未处理的 Promise 拒绝。
    try {
      const { ipcRenderer } = electron
      const res = await ipcRenderer.invoke('get-task-manager-list')
      runningTasks.value = res.workers ?? []
    } catch {
      // 取不到就保持上一次的列表
    }
  }
  const throttledGetRunningTasks = throttle(getRunningTasks, 2000)
  setInterval(throttledGetRunningTasks, 2 * 1000)
  getRunningTasks()
  return { runningTasks, getRunningTasks: throttledGetRunningTasks }
})
