import { describe, it, expect, vi } from 'vitest'

vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({
  sleep: vi.fn().mockResolvedValue(undefined)
}))

import {
  CHAT_GREET_DIALOG_CLOSE_SELECTOR,
  CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR,
  CHAT_GREET_DIALOG_SELECTOR,
  CHAT_GREET_DIALOG_STAY_SELECTOR,
  closeChatGreetDialog
} from './chat-greet-dialog.mjs'

function createPage({ button = { click: vi.fn().mockResolvedValue(undefined) } } = {}) {
  return {
    waitForSelector: vi.fn().mockResolvedValue(button),
    $: vi.fn().mockResolvedValue(button),
    waitForFunction: vi.fn().mockResolvedValue(true)
  }
}

describe('closeChatGreetDialog', () => {
  it('同时包含 BOSS 线上与 mock 站点的关闭选择器', () => {
    expect(CHAT_GREET_DIALOG_CLOSE_SELECTOR).toContain(
      '.zp-start-chat-greet-dialog .zp-start-chat-greet-close'
    )
    expect(CHAT_GREET_DIALOG_CLOSE_SELECTOR).toContain(
      '.zp-start-chat-greet-dialog .zp-start-chat-greet-footer .zp-start-chat-greet-btn:not(.zp-start-chat-greet-btn-primary)'
    )
    expect(CHAT_GREET_DIALOG_CLOSE_SELECTOR).toContain(
      '.greet-boss-dialog .greet-boss-footer .cancel-btn'
    )
  })

  it('wait=true 时等待弹窗出现，并优先点击线上「留在此页」', async () => {
    const click = vi.fn().mockResolvedValue(undefined)
    const page = createPage()
    page.$.mockImplementation(async (selector) =>
      selector === CHAT_GREET_DIALOG_STAY_SELECTOR ? { click } : null
    )
    const closed = await closeChatGreetDialog(page, { wait: true, timeout: 5000 })

    expect(closed).toBe(true)
    expect(page.waitForSelector).toHaveBeenCalledWith(CHAT_GREET_DIALOG_SELECTOR, {
      timeout: 5000
    })
    expect(page.$).toHaveBeenCalledTimes(1)
    expect(page.$).toHaveBeenCalledWith(CHAT_GREET_DIALOG_STAY_SELECTOR)
    expect(click).toHaveBeenCalledTimes(1)
    expect(page.waitForFunction).toHaveBeenCalled()
  })

  it('线上按钮缺失时回退到 mock 的 cancel-btn', async () => {
    const click = vi.fn().mockResolvedValue(undefined)
    const page = createPage()
    page.$.mockImplementation(async (selector) =>
      selector === CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR ? { click } : null
    )
    const closed = await closeChatGreetDialog(page, { wait: true, timeout: 5000 })

    expect(closed).toBe(true)
    expect(page.$).toHaveBeenNthCalledWith(1, CHAT_GREET_DIALOG_STAY_SELECTOR)
    expect(page.$).toHaveBeenNthCalledWith(2, expect.stringContaining('zp-start-chat-greet-close'))
    expect(page.$).toHaveBeenNthCalledWith(3, CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR)
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('wait=false 时只检查一次；没有按钮则不点击', async () => {
    const page = createPage({ button: null })
    const closed = await closeChatGreetDialog(page)

    expect(closed).toBe(false)
    expect(page.$).toHaveBeenCalledWith(CHAT_GREET_DIALOG_STAY_SELECTOR)
    expect(page.waitForSelector).not.toHaveBeenCalled()
    expect(page.waitForFunction).not.toHaveBeenCalled()
  })
})
