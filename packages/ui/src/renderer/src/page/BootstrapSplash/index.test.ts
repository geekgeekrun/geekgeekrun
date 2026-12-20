import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessageBox } from 'element-plus'
import BootstrapSplash from './index.vue'
import { gtagRenderer } from '@renderer/utils/gtag'

const replace = vi.fn()
vi.mock('vue-router', () => ({ useRouter: () => ({ replace }) }))
vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))
vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({ sleep: vi.fn(() => Promise.resolve()) }))

const wait = vi.fn()
const retry = vi.fn()
const forceRestart = vi.fn()
const quit = vi.fn()
const invoke = vi.fn()
const confirm = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  wait.mockResolvedValue({ ok: true })
  invoke.mockResolvedValue(undefined)
  confirm.mockResolvedValue('confirm')
  vi.spyOn(ElMessageBox, 'confirm').mockImplementation(confirm as never)
  vi.stubGlobal('api', { startup: { wait, retry, forceRestart, quit } })
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function mountSplash() {
  return mount(BootstrapSplash, { global: { plugins: [ElementPlus] } })
}

describe('启动状态页', () => {
  it('守护进程就绪后执行 pre-enter 并进入主界面', async () => {
    mountSplash()
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('pre-enter-setting-ui')
    expect(replace).toHaveBeenCalledWith('/main-layout')
  })

  it('配置向导是独立窗口，pre-enter 返回后主窗口仍进入主界面', async () => {
    invoke.mockResolvedValue(undefined)
    mountSplash()
    await flushPromises()

    expect(replace).toHaveBeenCalledWith('/main-layout')
    expect(replace).not.toHaveBeenCalledWith('/oobe')
  })

  it('失败时展示原因与重试/退出，不展示强制重启', async () => {
    wait.mockResolvedValue({ ok: false, reason: 'timeout', message: '等待守护进程就绪超时' })

    const wrapper = mountSplash()
    await flushPromises()

    expect(wrapper.find('[data-testid="startup-error"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('等待守护进程就绪超时')
    expect(wrapper.find('[data-testid="startup-retry"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="startup-quit"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="startup-force-restart"]').exists()).toBe(false)

    const failedCall = vi
      .mocked(gtagRenderer)
      .mock.calls.find(([name]) => name === 'startup_failed')
    expect(failedCall).toBeTruthy()
    expect(failedCall![1]).toEqual(
      expect.objectContaining({
        scene: 'bootstrap-splash',
        reason: 'timeout',
        can_force: false,
        elapsed_ms: expect.any(Number)
      })
    )
    expect(failedCall![1]).not.toHaveProperty('message')
    expect(failedCall![1]).not.toHaveProperty('detail')
  })

  it('IPC 本身拒绝时也落到失败态，不永远 loading', async () => {
    wait.mockRejectedValue(new Error('主进程挂了'))

    const wrapper = mountSplash()
    await flushPromises()

    expect(wrapper.find('[data-testid="startup-error"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('主进程挂了')
  })

  it('无响应且身份可核验时展示强制重启', async () => {
    wait.mockResolvedValue({
      ok: false,
      reason: 'unresponsive',
      message: '已有守护进程在运行，但没有响应。',
      canForce: true
    })

    const wrapper = mountSplash()
    await flushPromises()

    expect(wrapper.find('[data-testid="startup-force-restart"]').exists()).toBe(true)
  })

  it('点击重试后回到加载态并最终进入主界面', async () => {
    wait.mockResolvedValue({ ok: false, reason: 'spawn-exit', message: '启动失败' })
    retry.mockResolvedValue({ ok: true })

    const wrapper = mountSplash()
    await flushPromises()
    await wrapper.find('[data-testid="startup-retry"]').trigger('click')
    await flushPromises()

    expect(retry).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith('/main-layout')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'startup_retry_clicked',
      expect.objectContaining({ reason: 'spawn-exit' })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'startup_ready',
      expect.objectContaining({ was_slow: false, elapsed_ms: expect.any(Number) })
    )
  })

  it('强制重启需要二次确认，确认后执行', async () => {
    wait.mockResolvedValue({
      ok: false,
      reason: 'unresponsive',
      message: '无响应',
      canForce: true
    })
    forceRestart.mockResolvedValue({ ok: true })

    const wrapper = mountSplash()
    await flushPromises()
    await wrapper.find('[data-testid="startup-force-restart"]').trigger('click')
    await flushPromises()

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(forceRestart).toHaveBeenCalledTimes(1)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'startup_force_restart_clicked',
      expect.objectContaining({ reason: 'unresponsive' })
    )
  })

  it('取消强制重启确认时不执行', async () => {
    wait.mockResolvedValue({
      ok: false,
      reason: 'unresponsive',
      message: '无响应',
      canForce: true
    })
    confirm.mockRejectedValue(new Error('cancel'))

    const wrapper = mountSplash()
    await flushPromises()
    await wrapper.find('[data-testid="startup-force-restart"]').trigger('click')
    await flushPromises()

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(forceRestart).not.toHaveBeenCalled()
  })

  it('超过阈值仍未就绪时展示「仍在启动」', async () => {
    vi.useFakeTimers()
    let resolveWait: ((value: unknown) => void) | null = null
    wait.mockReturnValue(
      new Promise((resolve) => {
        resolveWait = resolve
      })
    )

    const wrapper = mountSplash()
    await vi.advanceTimersByTimeAsync(3_100)
    expect(wrapper.text()).toContain('仍在启动')
    expect(
      vi.mocked(gtagRenderer).mock.calls.filter(([name]) => name === 'startup_slow_hint_shown')
    ).toHaveLength(1)

    resolveWait!({ ok: true })
    await vi.advanceTimersByTimeAsync(0)
    await flushPromises()
    expect(replace).toHaveBeenCalledWith('/main-layout')
  })

  it('进入主界面失败上报 startup_enter_main_failed 并落到失败态', async () => {
    replace.mockRejectedValueOnce(new Error('route boom'))
    const wrapper = mountSplash()
    await flushPromises()
    expect(wrapper.find('[data-testid="startup-error"]').exists()).toBe(true)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'startup_enter_main_failed',
      expect.objectContaining({ scene: 'bootstrap-splash', error_code: 'enter_main_failed' })
    )
  })

  it('失败态点击退出上报 startup_quit_clicked 并调用退出', async () => {
    wait.mockResolvedValue({ ok: false, reason: 'timeout', message: '超时' })
    quit.mockResolvedValue(undefined)
    const wrapper = mountSplash()
    await flushPromises()
    await wrapper.find('[data-testid="startup-quit"]').trigger('click')
    await flushPromises()
    expect(quit).toHaveBeenCalledTimes(1)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'startup_quit_clicked',
      expect.objectContaining({ scene: 'bootstrap-splash', reason: 'timeout' })
    )
  })
})
