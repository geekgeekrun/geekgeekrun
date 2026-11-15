import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import FirstRunReadme from './index.vue'

// sleep 立即 resolve，避免 handleCancel 中的 500ms 等待造成慢/不稳定。
vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({
  sleep: () => Promise.resolve()
}))

const send = vi.fn()

function mountPage() {
  const wrapper = mount(FirstRunReadme, {
    global: {
      stubs: {
        ElButton: {
          name: 'ElButton',
          emits: ['click'],
          template: `<button @click="$emit('click', $event)"><slot /></button>`
        }
      }
    }
  })
  const frame = wrapper.find('iframe').element as HTMLIFrameElement
  const postMessage = vi.fn()
  Object.defineProperty(frame, 'contentWindow', {
    configurable: true,
    value: { postMessage }
  })
  return { wrapper, postMessage }
}

function dispatchMessage(data: unknown) {
  window.dispatchEvent(new MessageEvent('message', { data }))
}

beforeEach(() => {
  send.mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { send } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('FirstRunReadme', () => {
  it('用 iframe 加载独立协议页', () => {
    const { wrapper } = mountPage()
    const frame = wrapper.find('iframe')
    expect(frame.exists()).toBe(true)
    expect(frame.attributes('src')).toBe('landing-page/page.html#/term-of-use')
  })

  it('点击同意会向 iframe 请求校验，未收到结果时不发送同意 IPC', async () => {
    vi.useFakeTimers()
    const { wrapper, postMessage } = mountPage()
    const submitting = (wrapper.vm as any).handleSubmit()
    expect(postMessage).toHaveBeenCalledWith({ type: 'geekgeekrun:check-agreement' }, '*')
    await vi.advanceTimersByTimeAsync(3000)
    await submitting
    expect(send).not.toHaveBeenCalledWith('first-launch-notice-approve')
  })

  it('iframe 返回 true 后才发送 first-launch-notice-approve', async () => {
    const { wrapper } = mountPage()
    const submitting = (wrapper.vm as any).handleSubmit()
    dispatchMessage({ type: 'geekgeekrun:agreement-result', ok: true })
    await submitting
    await flushPromises()
    expect(send).toHaveBeenCalledWith('first-launch-notice-approve')
  })

  it('iframe 返回 false 时不发送同意 IPC', async () => {
    const { wrapper } = mountPage()
    const submitting = (wrapper.vm as any).handleSubmit()
    dispatchMessage({ type: 'geekgeekrun:agreement-result', ok: false })
    await submitting
    expect(send).not.toHaveBeenCalledWith('first-launch-notice-approve')
  })

  it('协议页请求打开外链时转既有 IPC', async () => {
    mountPage()
    dispatchMessage({
      type: 'geekgeekrun:open-external',
      url: 'https://about.zhipin.com/agreement/'
    })
    expect(send).toHaveBeenCalledWith(
      'open-external-link',
      'https://about.zhipin.com/agreement/'
    )
  })

  it('点击退出程序（handleCancel）关闭窗口', async () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {})
    const { wrapper } = mountPage()
    await (wrapper.vm as any).handleCancel()
    expect(closeSpy).toHaveBeenCalled()
    closeSpy.mockRestore()
  })
})
