import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import CookieAssistant from './index.vue'

// element-plus：ElForm 需要 validate；ElMessage 为命令式 API，均用替身。
const formValidate = vi.fn(() => Promise.resolve(true))
vi.mock('element-plus', () => {
  return {
    ElForm: {
      name: 'ElForm',
      props: ['model', 'rules'],
      template: '<form><slot /></form>',
      methods: {
        validate() {
          return formValidate()
        }
      }
    },
    ElMessage: Object.assign(vi.fn(), {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn()
    })
  }
})

// 组件里 useRouter 被调用但未实际使用，mock 掉避免依赖 router 注入。
vi.mock('vue-router', () => ({
  useRouter: () => ({})
}))

const passthroughInput = {
  name: 'ElInput',
  props: ['modelValue'],
  emits: ['update:modelValue', 'input'],
  template: `<textarea :value="modelValue" @input="$emit('update:modelValue', $event.target.value); $emit('input', $event.target.value)"></textarea>`
}
const passthroughSlot = (name: string) => ({ name, props: ['label', 'prop', 'type', 'closable'], template: '<div><slot /></div>' })

const invoke = vi.fn()
const send = vi.fn()
const on = vi.fn()
const once = vi.fn()
const removeListener = vi.fn()

// 采集通过 once/on 注册的 handler，便于主动触发。
let ipcHandlers: Record<string, (...args: unknown[]) => void> = {}

function validCookieArray() {
  return [
    {
      name: 'sid',
      value: 'abc',
      domain: '.zhipin.com',
      path: '/',
      secure: true,
      session: false,
      httpOnly: true
    }
  ]
}

function mountPage() {
  return mount(CookieAssistant, {
    global: {
      stubs: {
        ElInput: passthroughInput,
        ElFormItem: passthroughSlot('ElFormItem'),
        ElAlert: passthroughSlot('ElAlert'),
        ElButton: {
          name: 'ElButton',
          emits: ['click'],
          template: `<button @click="$emit('click', $event)"><slot /></button>`
        }
      }
    }
  })
}

beforeEach(() => {
  invoke.mockReset()
  invoke.mockResolvedValue(null)
  send.mockReset()
  on.mockReset()
  once.mockReset()
  removeListener.mockReset()
  formValidate.mockReset()
  formValidate.mockResolvedValue(true)
  ;(ElMessage.success as ReturnType<typeof vi.fn>).mockReset()
  ipcHandlers = {}
  once.mockImplementation((channel: string, handler: (...args: unknown[]) => void) => {
    ipcHandlers[channel] = handler
  })
  on.mockImplementation((channel: string, handler: (...args: unknown[]) => void) => {
    ipcHandlers[channel] = handler
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send, on, once, removeListener } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CookieAssistant', () => {
  it('挂载时读取 boss-cookies.json 并注册两个登录页监听', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('read-storage-file', { fileName: 'boss-cookies.json' })
    expect(Object.keys(ipcHandlers)).toEqual(
      expect.arrayContaining(['BOSS_ZHIPIN_COOKIE_COLLECTED', 'BOSS_ZHIPIN_LOGIN_PAGE_CLOSED'])
    )
    wrapper.unmount()
  })

  it('已存在合法 cookie 文件时回填输入框且不显示失效告警', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'read-storage-file') return Promise.resolve(validCookieArray())
      return Promise.resolve(null)
    })
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.cookieInvalid).toBe(false)
    expect(vm.formContent.collectedCookies).toContain('.zhipin.com')
  })

  it('cookie 文件非法时标记 cookieInvalid=true', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'read-storage-file') return Promise.resolve([{ name: 'x' }])
      return Promise.resolve(null)
    })
    const wrapper = mountPage()
    await flushPromises()
    expect((wrapper.vm as any).cookieInvalid).toBe(true)
  })

  it('点击启动登录发送 IPC 并切换到“等待登录”状态', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.handleClickLaunchLogin()
    expect(send).toHaveBeenCalledWith('launch-bosszhipin-login-page-with-preload-extension')
    expect(vm.loginCookieWaitingStatus).toBe(1) // WAITING_FOR_LOGIN
  })

  it('收到采集到的 cookie 且用户未手动改动时自动回填', async () => {
    const wrapper = mountPage()
    await flushPromises()
    // 先进入等待登录，收到 COOKIE_COLLECTED
    ipcHandlers['BOSS_ZHIPIN_COOKIE_COLLECTED']({}, { cookies: validCookieArray() })
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.loginCookieWaitingStatus).toBe(2) // COOKIE_COLLECTED
    expect(vm.formContent.collectedCookies).toContain('.zhipin.com')
  })

  it('用户已手动改动输入时，收到 cookie 不自动覆盖', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.hasUserMutateInput = true
    vm.formContent.collectedCookies = '用户自己输入的内容'
    await flushPromises()
    ipcHandlers['BOSS_ZHIPIN_COOKIE_COLLECTED']({}, { cookies: validCookieArray() })
    await flushPromises()
    expect(vm.formContent.collectedCookies).toBe('用户自己输入的内容')
  })

  it('点击确定：校验通过后写入 boss-cookies.json 并广播 cookie-saved', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formContent.collectedCookies = JSON.stringify(validCookieArray())
    await vm.handleSubmit()
    await flushPromises()
    expect(formValidate).toHaveBeenCalled()
    const writeCall = invoke.mock.calls.find((c) => c[0] === 'write-storage-file')
    expect(writeCall).toBeTruthy()
    expect(writeCall![1]).toMatchObject({ fileName: 'boss-cookies.json' })
    expect(ElMessage.success).toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith('cookie-saved')
  })

  it('**写入失败时提示错误，而不是「点确定无反应」**', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formContent.collectedCookies = JSON.stringify(validCookieArray())
    invoke.mockRejectedValueOnce(
      new Error("No handler registered for 'write-storage-file'")
    )

    await vm.handleSubmit()
    await flushPromises()

    expect(ElMessage.error).toHaveBeenCalledWith(
      expect.stringContaining('Cookie 保存失败')
    )
    // 没存成就不该广播「已保存」——否则调用方会以为成功、把窗口当成功关掉
    expect(send).not.toHaveBeenCalledWith('cookie-saved')
    expect(ElMessage.success).not.toHaveBeenCalled()
  })

  it('校验失败时不写入文件', async () => {
    formValidate.mockRejectedValue(new Error('invalid'))
    const wrapper = mountPage()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.handleSubmit().catch(() => {})
    await flushPromises()
    expect(invoke.mock.calls.some((c) => c[0] === 'write-storage-file')).toBe(false)
  })

  it('点击 EditThisCookie 链接打开扩展商店外链', async () => {
    const wrapper = mountPage()
    await flushPromises()
    ;(wrapper.vm as any).handleEditThisCookieExtensionStoreLinkClick()
    expect(send).toHaveBeenCalledWith(
      'open-external-link',
      expect.stringContaining('chromewebstore.google.com')
    )
  })

  it('点击取消关闭窗口', async () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mountPage()
    await flushPromises()
    ;(wrapper.vm as any).handleCancel()
    expect(closeSpy).toHaveBeenCalled()
    closeSpy.mockRestore()
  })

  it('卸载时移除监听并通知关闭登录页', async () => {
    const wrapper = mountPage()
    await flushPromises()
    wrapper.unmount()
    expect(removeListener).toHaveBeenCalledWith('BOSS_ZHIPIN_COOKIE_COLLECTED', expect.any(Function))
    expect(removeListener).toHaveBeenCalledWith(
      'BOSS_ZHIPIN_LOGIN_PAGE_CLOSED',
      expect.any(Function)
    )
    expect(send).toHaveBeenCalledWith('kill-bosszhipin-login-page-with-preload-extension')
  })
})
