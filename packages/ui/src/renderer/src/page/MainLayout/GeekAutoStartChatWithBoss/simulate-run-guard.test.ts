import { describe, expect, it, vi } from 'vitest'
import { checkLlmConfigOrGuide, confirmLlmQuota } from './simulate-run-guard'

describe('checkLlmConfigOrGuide', () => {
  it('配置有效时直接通过，不弹窗、不打开配置窗口', async () => {
    const invoke = vi.fn(async () => undefined)
    const confirm = vi.fn(async () => undefined)
    const showError = vi.fn()

    await expect(checkLlmConfigOrGuide({ invoke, confirm, showError })).resolves.toBe(true)

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('check-if-llm-config-list-valid')
    expect(confirm).not.toHaveBeenCalled()
    expect(showError).not.toHaveBeenCalled()
  })

  it('配置无效且用户选择修正时打开模型配置，但本次不继续', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'check-if-llm-config-list-valid') {
        throw new Error('CANNOT_FIND_VALID_CONFIG')
      }
      return undefined
    })
    const confirm = vi.fn(async () => undefined)
    const showError = vi.fn()

    await expect(checkLlmConfigOrGuide({ invoke, confirm, showError })).resolves.toBe(false)

    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('大模型配置不存在或者包含无效配置'),
      '',
      expect.objectContaining({
        confirmButtonText: '是',
        cancelButtonText: '否',
        closeOnClickModal: false,
        closeOnPressEscape: false
      })
    )
    expect(invoke).toHaveBeenCalledWith('llm-config')
    expect(showError).not.toHaveBeenCalled()
  })

  it('配置无效且用户选择否时不打开配置窗口，本次不继续', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'check-if-llm-config-list-valid') {
        throw new Error('CANNOT_FIND_VALID_CONFIG')
      }
      return undefined
    })
    const confirm = vi.fn(async () => {
      throw new Error('cancel')
    })
    const showError = vi.fn()

    await expect(checkLlmConfigOrGuide({ invoke, confirm, showError })).resolves.toBe(false)

    expect(invoke).not.toHaveBeenCalledWith('llm-config')
    expect(showError).not.toHaveBeenCalled()
  })

  it('配置检查本身抛其它异常时提示并阻止启动', async () => {
    const invoke = vi.fn(async () => {
      throw new Error('ipc broken')
    })
    const confirm = vi.fn(async () => undefined)
    const showError = vi.fn()

    await expect(checkLlmConfigOrGuide({ invoke, confirm, showError })).resolves.toBe(false)

    expect(showError).toHaveBeenCalledWith('大模型配置检查未通过，请重试')
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('confirmLlmQuota', () => {
  it('确认时返回 true，按钮与关闭守卫符合约定', async () => {
    const confirm = vi.fn(async () => undefined)
    await expect(confirmLlmQuota({ confirm })).resolves.toBe(true)

    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('消耗您的模型额度'),
      '模拟运行',
      expect.objectContaining({
        confirmButtonText: '我已了解额度会被消耗，请继续运行',
        cancelButtonText: '取消运行',
        type: 'warning',
        closeOnClickModal: false,
        closeOnPressEscape: false
      })
    )
  })

  it('取消时返回 false', async () => {
    const confirm = vi.fn(async () => {
      throw new Error('cancel')
    })
    await expect(confirmLlmQuota({ confirm })).resolves.toBe(false)
  })
})
