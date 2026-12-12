import { sleep } from '@geekgeekrun/utils/sleep.mjs'

/**
 * 「已向BOSS发送消息」弹窗的关闭逻辑。
 *
 * BOSS 线上与 mock 站点的类名不同：线上是 `zp-start-chat-greet-*`，
 * mock 是 `greet-boss-*`。这里同时兼容两套，避免线上开聊后弹窗一直挡着。
 */
export const CHAT_GREET_DIALOG_SELECTOR =
  '.greet-boss-dialog, .zp-start-chat-greet-dialog'

// BOSS 线上：底部「留在此页」（排除主按钮「继续沟通」）
export const CHAT_GREET_DIALOG_STAY_SELECTOR =
  '.zp-start-chat-greet-dialog .zp-start-chat-greet-footer .zp-start-chat-greet-btn:not(.zp-start-chat-greet-btn-primary)'
// BOSS 线上：右上角关闭
export const CHAT_GREET_DIALOG_LIVE_CLOSE_SELECTOR =
  '.zp-start-chat-greet-dialog .zp-start-chat-greet-close'
// mock 站点
export const CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR =
  '.greet-boss-dialog .greet-boss-footer .cancel-btn'

export const CHAT_GREET_DIALOG_CLOSE_SELECTOR = [
  CHAT_GREET_DIALOG_STAY_SELECTOR,
  CHAT_GREET_DIALOG_LIVE_CLOSE_SELECTOR,
  CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR
].join(', ')

/**
 * 关闭弹窗；返回是否找到了可点击的关闭按钮。
 *
 * @param {import('playwright').Page} page
 * @param {{ wait?: boolean, timeout?: number }} [options]
 *   wait=true 时等待弹窗出现（用于开聊响应之后）；否则只检查一次（用于清理残留）。
 */
export async function closeChatGreetDialog(page, { wait = false, timeout = 5000 } = {}) {
  if (wait) {
    await page.waitForSelector(CHAT_GREET_DIALOG_SELECTOR, { timeout }).catch(() => null)
  }
  // 显式按线上→mock 的顺序找按钮，确保 mock 同时带两套类名时也走线上路径
  const closeButton =
    (await page.$(CHAT_GREET_DIALOG_STAY_SELECTOR)) ??
    (await page.$(CHAT_GREET_DIALOG_LIVE_CLOSE_SELECTOR)) ??
    (await page.$(CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR))
  if (!closeButton) return false

  await closeButton.click()
  await sleep(500)
  // 等遮罩层消失，避免下一轮点击被它拦住
  await page
    .waitForFunction(
      (selector) => !document.querySelector(selector),
      CHAT_GREET_DIALOG_SELECTOR,
      { timeout: 3000 }
    )
    .catch(() => {})
  return true
}
