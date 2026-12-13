import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import MessageBox from './index.vue'

/**
 * messageBox 的倒计时（`autoSelectMs`）。
 *
 * 它是「浏览器反复启动失败」征询弹窗的交互核心：第一个按钮后挂一个倒计时，
 * 倒计时结束等价于选它（默认项 = 继续运行），并且**这个时长就是下一次退避的等待**。
 * 所以两条行为都必须钉住：到点自动选默认项、用户提前点任一按钮则撤销计时。
 */

const send = vi.fn()
const getMessageBoxParams = vi.fn()

/** 只取关闭相关的 IPC 调用，避免其它发送干扰倒计时断言。 */
const closeCalls = () => send.mock.calls.filter(([channel]) => channel === 'messagebox:close')

function mountPage(params: Record<string, unknown>) {
  getMessageBoxParams.mockResolvedValue(params)
  return mount(MessageBox)
}

beforeEach(() => {
  vi.useFakeTimers()
  send.mockReset()
  getMessageBoxParams.mockReset()
  vi.stubGlobal('api', { getMessageBoxParams })
  vi.stubGlobal('electron', { ipcRenderer: { send } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('messageBox 倒计时', () => {
  it('第一个按钮显示倒计时，到点自动按默认项关闭（退出码 0）', async () => {
    const wrapper = mountPage({
      type: 'warning',
      message: '浏览器进程在 135 秒内重启了 6 次，您的浏览器配置可能存在问题；是否继续运行？',
      buttons: ['是的，继续运行', '中止执行'],
      autoSelectMs: 3000
    })
    await flushPromises()

    expect(wrapper.text()).toContain('是的，继续运行（3s）')
    expect(wrapper.text()).toContain('中止执行')
    expect(closeCalls()).toHaveLength(0)

    vi.advanceTimersByTime(3000)
    await flushPromises()

    expect(closeCalls()).toEqual([['messagebox:close', 0]])
  })

  it('图标与正文在同一行，按钮独立成行（结构约束）', async () => {
    // 图标/正文/按钮不能挤在同一行：正文会被挤成窄条，按钮会被拉伸成满高方块。
    // 锁住结构，防止布局退化成横向三列。
    const wrapper = mountPage({
      type: 'warning',
      message: '浏览器进程在 135 秒内重启了 6 次',
      buttons: ['是的，继续运行', '中止执行'],
      autoSelectMs: 60_000
    })
    await flushPromises()

    const inner = wrapper.find('.messagebox__inner')
    // 只有两块：内容行 + 按钮行
    expect(inner.element.children).toHaveLength(2)
    expect(inner.element.children[0].classList.contains('messagebox__content')).toBe(true)
    expect(inner.element.children[1].classList.contains('messagebox__buttons')).toBe(true)
    // 图标与正文必须同属内容行
    expect(wrapper.find('.messagebox__content .messagebox__icon').exists()).toBe(true)
    expect(wrapper.find('.messagebox__content .messagebox__body').exists()).toBe(true)
  })

  it('没有 autoSelectMs 时不显示倒计时、也不会自动关闭', async () => {
    const wrapper = mountPage({
      type: 'info',
      message: '普通消息',
      buttons: ['确定']
    })
    await flushPromises()

    expect(wrapper.text()).toContain('确定')
    expect(wrapper.text()).not.toMatch(/（\d+s）/)

    vi.advanceTimersByTime(60_000)
    await flushPromises()
    expect(closeCalls()).toHaveLength(0)
  })

  it('用户提前点第二个按钮 → 中止（退出码 1），并撤销倒计时', async () => {
    const wrapper = mountPage({
      type: 'warning',
      message: '是否继续运行？',
      buttons: ['是的，继续运行', '中止执行'],
      autoSelectMs: 5000
    })
    await flushPromises()

    await wrapper.findAll('button')[1].trigger('click')
    expect(closeCalls()).toEqual([['messagebox:close', 1]])

    // 计时器已被撤销：再走过原定的倒计时，不应再发一次「继续」
    send.mockClear()
    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(closeCalls()).toHaveLength(0)
  })
})
