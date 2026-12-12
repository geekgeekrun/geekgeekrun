import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createOobeState, type OobeInitialState, type OobeState } from './model'

/**
 * OOBE 的共享状态。
 *
 * 步骤组件直接读写 store 而不是层层透传 + 修改 prop：向导是一个整体事务，
 * 每一步都读写同一份草稿；用 store 也避免 `vue/no-mutating-props`。
 * 状态只在进入向导时创建一次（`initialize`），离开/完成后由路由卸载。
 */
export const useOobeStore = defineStore('oobe', () => {
  const state = ref<OobeState | null>(null)

  function initialize(initial: OobeInitialState): void {
    state.value = createOobeState(initial)
  }

  function reset(): void {
    state.value = null
  }

  return { state, initialize, reset }
})
