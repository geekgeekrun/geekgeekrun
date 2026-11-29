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

// 遮罩自己的「立即结束」按钮。测试不装 Element Plus，用真实 <button> 透传
// fallthrough 的 class / @click。
const ElButtonStub = {
  name: 'ElButton',
  template: '<button><slot /></button>'
}

// 摸鱼进度条。断言的是「传进去的百分比与颜色」，不是 Element Plus 内部结构。
const ElProgressStub = {
  name: 'ElProgress',
  props: ['percentage', 'color', 'strokeWidth', 'showText', 'strokeLinecap'],
  template:
    '<div class="el-progress-stub" :data-percentage="percentage" :data-color="color" :data-stroke-width="strokeWidth"></div>'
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
      stubs: {
        'el-dialog': ElDialogStub,
        'el-button': ElButtonStub,
        'el-progress': ElProgressStub
      }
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
  it('初始渲染 5 个前置检查步骤 + 运行步骤，首个为进行中(👉)其余待办(🕐)', () => {
    const wrapper = mountOverlay()
    const text = wrapper.text()
    // 步骤描述来自 getAutoStartChatSteps()
    expect(text).toContain('启动子进程')
    expect(text).toContain('Puppeteer 可执行程序检查')
    expect(text).toContain('浏览器初始化测试页面访问')
    expect(text).toContain('Cookie 格式检查')
    expect(text).toContain('登录状态检查')
    // stepsForRender：无 fulfilled -> 第一个变 pending
    expect((text.match(/👉/g) || []).length).toBe(1)
    expect((text.match(/🕐/g) || []).length).toBe(5)
  })

  it('运行状态是步骤列表的最后一项', () => {
    const wrapper = mountOverlay()
    const items = wrapper.findAll('li')
    expect(items[items.length - 1].text()).toContain('运行自动开聊')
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
        workerId: 'w1',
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

  it('已跳过的步骤显示 ⏭️，且不会被下一轮推进覆盖成进行中', async () => {
    const wrapper = mountOverlay()
    const sendStep = (id: string, status: string) => {
      ipcHandlers['worker-to-gui-message'](
        {},
        {
          workerId: 'w1',
          data: {
            type: 'prerequisite-step-by-step-check',
            runRecordId: 1,
            step: { id, status }
          }
        }
      )
    }
    for (const id of ['worker-launch', 'puppeteer-executable-check', 'browser-init-test']) {
      sendStep(id, 'fulfilled')
    }
    for (const id of ['basic-cookie-check', 'login-status-check']) {
      sendStep(id, 'skipped')
    }
    await wrapper.vm.$nextTick()

    const text = wrapper.text()
    expect((text.match(/✅/g) || []).length).toBe(3)
    expect((text.match(/⏭️/g) || []).length).toBe(2)
    // 前置步骤都已处理完，运行步骤接棒成为进行中
    expect((text.match(/👉/g) || []).length).toBe(1)
  })

  it('runRecordId 不匹配的消息将被忽略', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-to-gui-message'](
      {},
      {
        workerId: 'w1',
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

  it('worker 侧字符串形式的 runRecordId（minimist 的产物）仍能匹配数字 prop', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-to-gui-message'](
      {},
      {
        workerId: 'w1',
        data: {
          type: 'prerequisite-step-by-step-check',
          runRecordId: '1',
          step: { id: 'worker-launch', status: 'fulfilled' }
        }
      }
    )
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('✅')
  })

  it('worker 异常退出(非 NORMAL 码)时运行步骤显示 ⛔️', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 85 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('⛔️')
    expect(send).toHaveBeenCalled() // gtagRenderer 埋点
  })

  it('worker 正常退出(NORMAL=0)时运行步骤显示 ✅', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 0 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('✅')
  })

  it('workerId 不匹配的退出事件被忽略', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'other', code: 85 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain('⛔️')
    expect(wrapper.text()).not.toContain('✅')
  })

  it('restarting=true 的退出不是终态：不把运行步骤标成已退出', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 85, restarting: true })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain('⛔️')
    expect(wrapper.text()).not.toContain('✅')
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
    expect(wrapper.text()).toContain('⛔️')
    // detail 以可读形式附上
    expect(wrapper.text()).toContain('check-cookie')
  })

  it('退出事件不带 reason 时仍以 ⛔️ 标记、不显示原因行', async () => {
    const wrapper = mountOverlay()
    ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 85 })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('⛔️')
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

      // 6 步：1 已完成 + 1 进行中 + 4 待办（含运行步骤）
      expect(wrapper.text().match(/🕐/g)?.length).toBe(4)
    })

    it('快照为空时维持全待办，不抛错', async () => {
      invoke.mockResolvedValue(taskWith({}))
      const wrapper = mountOverlay()
      await flushPromises()
      await wrapper.vm.$nextTick()
      expect(wrapper.text().match(/🕐/g)?.length).toBe(5)
      expect(wrapper.text()).toContain('👉')
    })
  })


  /**
   * 红色的退出原因行只该在「运行过程中确实出现问题」时出现。
   *
   * 此前它是上一次运行遗留下来的：worker 退出时写进去，之后**没有任何地方清掉**——
   * 用户点「结束任务」后，下一次开始运行，运行浮层里还挂着一行红色的
   * 「用户主动停止」。而且「用户主动停止」本来就不是问题，却被当成问题显示了。
   */
  describe('红色退出原因行：只在确实出现问题时显示', () => {
    const abnormalExit = {
      workerId: 'w1',
      code: 82,
      reason: { code: 'LOGIN_STATUS_INVALID', message: '登录状态无效，请重新登录 BOSS 直聘' }
    }
    const redText = (wrapper: ReturnType<typeof mountOverlay>) => wrapper.find('.exit-reason-text')

    it('刚显示、还没出过问题时没有红色文本', () => {
      const wrapper = mountOverlay()
      expect(redText(wrapper).exists()).toBe(false)
    })

    it('运行中出现问题 → 显示（对照组）', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-exited']({}, abnormalExit)
      await wrapper.vm.$nextTick()
      expect(redText(wrapper).exists()).toBe(true)
      expect(redText(wrapper).text()).toContain('登录状态无效')
    })

    it('**每次开始运行（show）都先把上一次遗留的红色文本隐藏**', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-exited']({}, abnormalExit)
      await wrapper.vm.$nextTick()
      expect(redText(wrapper).exists()).toBe(true)

      ;(wrapper.vm as any).show() // 用户再次点「开始求职」
      await wrapper.vm.$nextTick()

      expect(redText(wrapper).exists()).toBe(false)
      // 运行步骤也回到未完成，不能还停在 ⛔️
      expect(wrapper.text()).not.toContain('⛔️')
    })

    it('对话框关闭（closed）后清掉——不留到下一次打开', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-exited']({}, abnormalExit)
      await wrapper.vm.$nextTick()

      wrapper.findComponent({ name: 'ElDialog' }).vm.$emit('closed')
      await wrapper.vm.$nextTick()

      expect(redText(wrapper).exists()).toBe(false)
    })

    it('新一轮运行（runRecordId 变化）也清掉', async () => {
      const wrapper = mountOverlay({ runRecordId: 1 })
      ipcHandlers['worker-exited']({}, abnormalExit)
      await wrapper.vm.$nextTick()

      await wrapper.setProps({ runRecordId: 2 })

      expect(redText(wrapper).exists()).toBe(false)
    })

    it('**用户主动停止不是问题：不显示红色文本**，状态为正常退出', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-exited'](
        {},
        { workerId: 'w1', code: 143, reason: { code: 'USER_STOPPED', message: '用户主动停止' } }
      )
      await wrapper.vm.$nextTick()
      expect(redText(wrapper).exists()).toBe(false)
      expect(wrapper.text()).toContain('✅')
      expect(wrapper.text()).not.toContain('用户主动停止')
    })

    it('正常退出也没有红色文本', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-exited'](
        {},
        { workerId: 'w1', code: 0, reason: { code: 'NORMAL', message: '正常退出' } }
      )
      await wrapper.vm.$nextTick()
      expect(redText(wrapper).exists()).toBe(false)
    })

    it('先停止、再开始下一次运行：全程不会有红色文本', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-exited'](
        {},
        { workerId: 'w1', code: 143, reason: { code: 'USER_STOPPED', message: '用户主动停止' } }
      )
      ;(wrapper.vm as any).show()
      await wrapper.vm.$nextTick()
      expect(redText(wrapper).exists()).toBe(false)
    })
  })

  /**
   * 摸鱼模式：计数 → 进入（倒计时）→ 用户点「立即结束」。
   *
   * 状态由 worker 推送，界面自己按秒重算倒计时；未启用时一条也不展示，
   * 运行结束后立即消失。
   */
  describe('摸鱼模式进度与立即结束', () => {
    const countingState = {
      enabled: true,
      opTimes: 100,
      pauseMinute: 15,
      recordedOpCount: 40,
      totalEnabledTimes: 0,
      phase: 'counting',
      sageTimeEndAt: null
    }

    const sendSageState = (state: Record<string, unknown>) => {
      ipcHandlers['worker-to-gui-message'](
        {},
        {
          workerId: 'w1',
          data: { type: 'sage-time-state', state }
        }
      )
    }

    it('计数阶段展示「还剩多少次请求」与橙色进度条', async () => {
      const wrapper = mountOverlay()
      sendSageState(countingState)
      await wrapper.vm.$nextTick()

      expect(wrapper.text()).toContain('60次请求后进入摸鱼模式')
      const bar = wrapper.find('.sage-time-progress')
      expect(bar.exists()).toBe(true)
      // 40/100
      expect(bar.attributes('data-percentage')).toBe('40')
      expect(bar.attributes('data-color')).toBe('#f0a020')
      expect(bar.attributes('data-stroke-width')).toBe('4')
    })

    it('摸鱼模式未启用时不展示任何摸鱼信息', async () => {
      const wrapper = mountOverlay()
      sendSageState({ ...countingState, enabled: false })
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.sage-time-progress').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('次请求后进入摸鱼模式')
    })

    it('只处理自己这个 worker 的状态消息', async () => {
      const wrapper = mountOverlay()
      ipcHandlers['worker-to-gui-message'](
        {},
        {
          workerId: 'another-worker',
          data: { type: 'sage-time-state', state: countingState }
        }
      )
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.sage-time-progress').exists()).toBe(false)
    })

    it('进入摸鱼后展示倒计时与「立即结束」，点击请求主进程跳过', async () => {
      const wrapper = mountOverlay()
      sendSageState({
        enabled: true,
        opTimes: 100,
        pauseMinute: 15,
        recordedOpCount: 101,
        totalEnabledTimes: 1,
        phase: 'saging',
        pauseMs: 900_000,
        sageTimeEndAt: Date.now() + 90_000
      })
      await wrapper.vm.$nextTick()

      expect(wrapper.text()).toContain('90秒后结束摸鱼模式')
      const bar = wrapper.find('.sage-time-progress')
      expect(bar.attributes('data-color')).toBe('#22a6e0')
      // 剩余 90s / 总 900s
      expect(bar.attributes('data-percentage')).toBe('10')

      // 测试里没有注册 Element Plus，<el-button> 会渲染成同名原生元素，
      // 按 class 定位即可（@click 仍作为原生监听生效）
      const skipButton = wrapper.find('.sage-time-inline__button')
      expect(skipButton.exists()).toBe(true)
      expect(skipButton.text()).toContain('立即结束')
      await skipButton.trigger('click')
      await flushPromises()

      expect(invoke).toHaveBeenCalledWith('skip-sage-time', { workerId: 'w1' })
    })

    it('倒计时期间按秒刷新剩余时间', async () => {
      const wrapper = mountOverlay()
      sendSageState({
        enabled: true,
        opTimes: 100,
        pauseMinute: 15,
        recordedOpCount: 101,
        totalEnabledTimes: 1,
        phase: 'saging',
        pauseMs: 900_000,
        sageTimeEndAt: Date.now() + 90_000
      })
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('90秒后结束摸鱼模式')

      await vi.advanceTimersByTimeAsync(5_000)
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('85秒后结束摸鱼模式')
    })

    it('运行结束后直接消失（遮罩保留以呈现退出原因）', async () => {
      const wrapper = mountOverlay()
      sendSageState(countingState)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.sage-time-progress').exists()).toBe(true)

      ipcHandlers['worker-exited']({}, { workerId: 'w1', code: 0 })
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.sage-time-progress').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('次请求后进入摸鱼模式')
    })

    it('挂载时从任务运行态快照恢复摸鱼状态', async () => {
      invoke.mockResolvedValue({
        workers: [
          {
            workerId: 'w1',
            runtimeStorage: {
              stepStatusMapByStepId: {},
              sageTime: countingState
            }
          }
        ]
      })
      const wrapper = mountOverlay()
      await flushPromises()
      await wrapper.vm.$nextTick()

      expect(wrapper.text()).toContain('60次请求后进入摸鱼模式')
    })
  })
})
