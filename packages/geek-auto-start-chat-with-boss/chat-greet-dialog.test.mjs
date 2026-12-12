import { describe, it, expect, vi } from 'vitest'

vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({
  sleep: vi.fn().mockResolvedValue(undefined)
}))

import {
  CHAT_GREET_DIALOG_CLOSE_SELECTOR,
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

  it('wait=true 时等待弹窗出现并点击关闭按钮', async () => {
    const page = createPage()
    const closed = await closeChatGreetDialog(page, { wait: true, timeout: 5000 })

    expect(closed).toBe(true)
    expect(page.waitForSelector).toHaveBeenCalledWith(CHAT_GREET_DIALOG_CLOSE_SELECTOR, {
      timeout: 5000
    })
    expect(page.$).not.toHaveBeenCalled()
    expect(page.waitForFunction).toHaveBeenCalled()
  })

  it('wait=false 时只检查一次；没有按钮则不点击', async () => {
    const page = createPage({ button: null })
    const closed = await closeChatGreetDialog(page)

    expect(closed).toBe(false)
    expect(page.$).toHaveBeenCalledWith(CHAT_GREET_DIALOG_CLOSE_SELECTOR)
    expect(page.waitForSelector).not.toHaveBeenCalled()
    expect(page.waitForFunction).not.toHaveBeenCalled()
  })
})
