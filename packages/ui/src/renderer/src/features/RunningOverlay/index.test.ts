import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import RunningOverlay from './index.vue'

// el-dialog 使用 teleport / 遮罩，测试中用替身透传默认插槽与 op-buttons 插槽
const ElDialogStub = {
  name: 'ElDialog',
  props: ['modelValue'],
  template: `<div class="el-dialog-stub" :data-visible="String(modelValue)">
      <slot />
      <slot name="op-buttons" :current-running-status="0" />
    </div>`
}

const invoke = vi.fn()
const send = vi.fn()
// 记录各 channel 注册的 handler，便于测试中主动触发
let ipcHandlers: Record<string, (...args: unknown[]) => void> = {}
const on = vi.fn((channel: string, handler: (...args: unknown[]) => void) => {
  ipcHandlers[channel] = handler
  return () => {
    delete ipcHandlers[channel]
  }
})

function mountOverlay(props: Record<string, unknown> = {}) {
  return mount(RunningOverlay, {
    props: { workerId: 'w1', runRecordId: 1, ...props },
    global: {
      stubs: { 'el-dialog': ElDialogStub }
    }
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  invoke.mockReset()
  invoke.mockResolvedValue({ workers: [] })
  send.mockReset()
  on.mockClear()
  ipcHandlers = {}
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send, on } })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('RunningOverlay', () => {
  it('初始渲染 4 个前置检查步骤，首个为进行中(👉)其余待办(🕐)', () => {
    const wrapper = mountOverlay()
    const text = wrapper.text()
    // 步骤描述来自 getAutoStartChatSteps()
    expect(text).toContain('启动子进程')
    expect(text).toContain('Puppeteer 可执行程序检查')
    expect(text).toContain('Cookie 格式检查')
    expect(text).toContain('登录状态检查')
    // stepsForRender：无 fulfilled -> 第一个变 pending
    expect((text.match(/👉/g) || []).length).toBe(1)
    expect((text.match(/🕐/g) || []).length).toBe(3)
  })

  it('默认运行状态文案为“正在运行中”', () => {
    const wrapper = mountOverlay()
    expect(wrapper.text()).toContain('正在运行中')
  })

  it('暴露的 show()/hide() 控制对话框可见性', async () => {
    const wrapper = mountOverlay()
    const vm = wrapper.vm as unknown as { show: () => void; hide: () => void }

    expect(wrapper.find('.el-dialog-stub').attributes('data-visible')).toBe('false')
    vm.show()
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.el-dialog-stub').attributes('data-visible')).toBe('true')
    vm.hide()
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.el-dialog-stub').attributes('data-visible')).toBe('false')
  })

  it('注册了 worker-to-gui-message 与 worker-exited 两个监听', () => {
    mountOverlay()
    expect(Object.keys(ipcHandlers)).toEqual(
      expect.arrayContaining(['worker-to-gui-message', 'worker-exited'])
    )
  })

  it('收到匹配的 prerequisite 步骤消息后更新对应步骤状态为已完成(✅)', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-to-gui-message'](
      {},
      {
        data: {
          type: 'prerequisite-step-by-step-check',
          runRecordId: 1,
          step: { id: 'worker-launch', status: 'fulfilled' }
        }
      }
    )
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('✅')
  })

  it('runRecordId 不匹配的消息将被忽略', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-to-gui-message'](
      {},
      {
        data: {
          type: 'prerequisite-step-by-step-check',
          runRecordId: 999,
          step: { id: 'worker-launch', status: 'fulfilled' }
        }
      }
    )
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain('✅')
  })

  it('worker 异常退出(非 NORMAL 码)时状态文案变为“程序异常退出”', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 85 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('程序异常退出')
    expect(send).toHaveBeenCalled() // gtagRenderer 埋点
  })

  it('worker 正常退出(NORMAL=0)时状态文案变为“程序已正常退出”', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 0 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('程序已正常退出')
  })

  it('workerId 不匹配的退出事件被忽略', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'other', code: 85 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('正在运行中')
  })

  it('退出事件带 reason 时呈现带上下文的说明而非仅数字', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited'](
      {},
      {
        workerId: 'w1',
        code: 82,
        reason: {
          code: 'LOGIN_STATUS_INVALID',
          message: '登录状态无效，请重新登录 BOSS 直聘',
          detail: { step: 'check-cookie' },
          source: 'report'
        }
      }
    )
    await wrapper.vm.$nextTick()
    // 用户可见的是「为什么」——带上下文的说明，而不是一个要查表的数字
    expect(wrapper.text()).toContain('登录状态无效，请重新登录 BOSS 直聘')
    expect(wrapper.text()).toContain('程序异常退出')
    // detail 以可读形式附上
    expect(wrapper.text()).toContain('check-cookie')
  })

  it('退出事件不带 reason 时维持旧文案、不显示原因行', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 85 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('程序异常退出')
    expect(wrapper.text()).not.toContain('（') // 无 reason 时不应出现 detail 括号
  })

  it('卸载时移除 worker-to-gui-message 监听', async () => {
    const wrapper = mountOverlay()
    expect(ipcHandlers['worker-to-gui-message']).toBeTypeOf('function')
    wrapper.unmount()
    await flushPromises()
    expect(ipcHandlers['worker-to-gui-message']).toBeUndefined()
  })

  /**
   * 运行态恢复：守护进程把步骤状态记进任务的 runtimeStorage，
   * 界面重新挂载后据此把进度恢复出来。这条链路此前整条是死的
   * （字段没人写、也不在 /api/tasks 的投影里），表现是「切回页面后对话框没了、
   * 步骤退回全待办」，而任务其实还在跑。
   */
  describe('从任务运行态快照恢复进度', () => {
    const taskWith = (map: Record<string, unknown>) => ({
      workers: [{ workerId: 'w1', runtimeStorage: { stepStatusMapByStepId: map } }]
    })

    it('把快照里的步骤状态应用到界面', async () => {
      invoke.mockResolvedValue(
        taskWith({
          'worker-launch': { step: { id: 'worker-launch', status: 'fulfilled' }, runRecordId: 1 },
          'puppeteer-executable-check': {
            step: { id: 'puppeteer-executable-check', status: 'fulfilled' },
            runRecordId: 1
          }
        })
      )
      const wrapper = mountOverlay()
      await flushPromises()
      await wrapper.vm.$nextTick()

      const text = wrapper.text()
      expect(text).toContain('✅')
      // 两个已完成之后那一个被算作进行中
      expect(text).toContain('👉')
    })

    it('**快照里没有的步骤回落为待办**，而不是连图标都不画', async () => {
      invoke.mockResolvedValue(
        taskWith({
          'worker-launch': { step: { id: 'worker-launch', status: 'fulfilled' }, runRecordId: 1 }
        })
      )
      const wrapper = mountOverlay()
      await flushPromises()
      await wrapper.vm.$nextTick()

      // 4 步：1 已完成 + 1 进行中 + 2 待办
      expect(wrapper.text().match(/🕐/g)?.length).toBe(2)
    })

    it('快照为空时维持全待办，不抛错', async () => {
      invoke.mockResolvedValue(taskWith({}))
      const wrapper = mountOverlay()
      await flushPromises()
      await wrapper.vm.$nextTick()
      expect(wrapper.text().match(/🕐/g)?.length).toBe(3)
      expect(wrapper.text()).toContain('👉')
    })
  })

})
