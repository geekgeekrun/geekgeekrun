import { chromium, expect, test } from '@playwright/test'
import {
  readBossInfoFromPage,
  readChatListFromPage,
  readConversationFromPage,
  readHistoryMessagesFromPage,
  readSelectedFriendFromPage,
  readUserInfoFromPage
} from '../packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/page-readers.mjs'

/**
 * 非 Electron 的序列化边界测试：用真实 Chromium 的 page.evaluate 验证读取器
 * 只返回 JSON 可序列化字段。不触达 BOSS、不出网。
 */
test('已读不回提醒：page.evaluate 只返回 JSON 白名单字段', async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent(`
      <div class="main-wrap">
        <div class="chat-user"></div>
      </div>
      <div class="chat-conversation">
        <div class="chat-record"></div>
        <div class="chat-im chat-editor"></div>
      </div>
      <div class="message-content">
        <div class="chat-record"></div>
      </div>
    `)

    await page.evaluate(() => {
      const main = document.querySelector('.main-wrap') as any
      main.__vue__ = {
        $store: { state: { userInfo: { encryptUserId: 'u1', name: '我', avatar: 'x' } } }
      }
      ;(document.querySelector('.chat-user') as any).__vue__ = {
        list: [
          {
            encryptJobId: 'job-1',
            brandName: 'A 公司',
            updateTime: 111,
            lastIsSelf: true,
            lastMsgStatus: 2,
            lastText: '你好',
            unreadCount: 0,
            avatar: 'x',
            __ob__: {}
          }
        ]
      }
      ;(document.querySelector('.chat-conversation .chat-record') as any).__vue__ = {
        boss: { encryptBossId: 'b1', name: 'Boss', title: 'HR', extra: 'x' }
      }
      ;(document.querySelector('.chat-conversation') as any).__vue__ = {
        selectedFriend$: { positionName: '前端开发', extra: 'x' }
      }
      ;(document.querySelector('.chat-conversation .chat-im.chat-editor') as any).__vue__ = {
        conversation$: { encryptJobId: 'job-1', bothTalked: false, extra: 'x' }
      }
      ;(document.querySelector('.message-content .chat-record') as any).__vue__ = {
        list$: [
          {
            mid: 'm1',
            style: 'received',
            type: 'text',
            time: 222,
            text: '在吗',
            status: 2,
            templateId: 1,
            messageType: 'text',
            bizType: 0,
            isSelf: false,
            extend: { greetingQuestionAnswer: { a: 1 }, other: 2 },
            dialog: { type: 3, other: 4 },
            image: { originImage: { url: { height: 1, width: 2 } }, other: 5 },
            __ob__: {}
          }
        ]
      }
    })

    expect(await page.evaluate(readUserInfoFromPage)).toEqual({
      encryptUserId: 'u1',
      name: '我'
    })
    expect(await page.evaluate(readBossInfoFromPage)).toEqual({
      encryptBossId: 'b1',
      name: 'Boss',
      title: 'HR'
    })
    expect(await page.evaluate(readChatListFromPage)).toEqual([
      {
        encryptJobId: 'job-1',
        brandName: 'A 公司',
        updateTime: 111,
        lastIsSelf: true,
        lastMsgStatus: 2,
        lastText: '你好',
        unreadCount: 0
      }
    ])
    expect(await page.evaluate(readConversationFromPage)).toEqual({
      encryptJobId: 'job-1',
      bothTalked: false
    })
    expect(await page.evaluate(readSelectedFriendFromPage)).toEqual({
      positionName: '前端开发'
    })

    const history = await page.evaluate(readHistoryMessagesFromPage)
    expect(history).toEqual([
      {
        mid: 'm1',
        style: 'received',
        type: 'text',
        time: 222,
        text: '在吗',
        status: 2,
        templateId: 1,
        messageType: 'text',
        bizType: 0,
        isSelf: false,
        extend: { greetingQuestionAnswer: { a: 1 } },
        dialog: { type: 3 },
        image: { originImage: { url: { height: 1, width: 2 } } }
      }
    ])

    // 最关键的一条：Playwright 的 JSON 序列化往返后内容不变
    expect(JSON.parse(JSON.stringify(history))).toEqual(history)
  } finally {
    await browser.close().catch(() => {})
  }
})
