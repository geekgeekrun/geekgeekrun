import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  readBossInfoFromPage,
  readChatListFromPage,
  readConversationFromPage,
  readHistoryMessagesFromPage,
  readSelectedFriendFromPage,
  readUserInfoFromPage
} from './page-readers.mjs'

/** 用 selector → 假元素建一个最小 document；页面读取器只依赖 querySelector。 */
function stubDocument(elements: Record<string, unknown>): void {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => elements[selector] ?? null
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('page-readers 只返回 JSON 可序列化白名单字段', () => {
  it('userInfo：只保留 encryptUserId/name，丢弃头像与 Vue 内部字段', () => {
    stubDocument({
      '.main-wrap': {
        __vue__: {
          $store: {
            state: {
              userInfo: {
                encryptUserId: 'uid-1',
                name: '张三',
                avatar: 'avatar.png',
                __ob__: { dep: {} }
              }
            }
          }
        }
      }
    })

    const result = readUserInfoFromPage()
    expect(result).toEqual({ encryptUserId: 'uid-1', name: '张三' })
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
    expect(result).not.toHaveProperty('__ob__')
  })

  it('bossInfo：只保留 encryptBossId/name/title', () => {
    stubDocument({
      '.chat-conversation .chat-record': {
        __vue__: {
          boss: { encryptBossId: 'boss-1', name: '李四', title: 'HR', extra: 'x' }
        }
      }
    })
    expect(readBossInfoFromPage()).toEqual({
      encryptBossId: 'boss-1',
      name: '李四',
      title: 'HR'
    })
  })

  it('chatList：只保留判定用到的七个字段；非数组返回空数组', () => {
    stubDocument({
      '.main-wrap .chat-user': {
        __vue__: {
          list: [
            {
              encryptJobId: 'job-1',
              brandName: 'A 公司',
              updateTime: 123,
              lastIsSelf: true,
              lastMsgStatus: 2,
              lastText: '你好',
              unreadCount: 0,
              avatar: 'x',
              __ob__: {}
            }
          ]
        }
      }
    })

    expect(readChatListFromPage()).toEqual([
      {
        encryptJobId: 'job-1',
        brandName: 'A 公司',
        updateTime: 123,
        lastIsSelf: true,
        lastMsgStatus: 2,
        lastText: '你好',
        unreadCount: 0
      }
    ])

    stubDocument({ '.main-wrap .chat-user': { __vue__: { list: null } } })
    expect(readChatListFromPage()).toEqual([])
  })

  it('history：list$ 优先、records$ 兜底，消息只保留白名单字段', () => {
    stubDocument({
      '.message-content .chat-record': {
        __vue__: {
          list$: [
            {
              mid: 'm1',
              style: 'received',
              type: 'text',
              time: 111,
              text: '在吗',
              status: 2,
              templateId: 1,
              messageType: 'text',
              bizType: 0,
              isSelf: false,
              extend: { greetingQuestionAnswer: { a: 1 }, other: 2 },
              dialog: { type: 3, extra: 4 },
              image: { originImage: { url: { height: 10, width: 20 } }, extra: 1 },
              __ob__: {}
            }
          ]
        }
      }
    })

    expect(readHistoryMessagesFromPage()).toEqual([
      {
        mid: 'm1',
        style: 'received',
        type: 'text',
        time: 111,
        text: '在吗',
        status: 2,
        templateId: 1,
        messageType: 'text',
        bizType: 0,
        isSelf: false,
        extend: { greetingQuestionAnswer: { a: 1 } },
        dialog: { type: 3 },
        image: { originImage: { url: { height: 10, width: 20 } } }
      }
    ])

    stubDocument({
      '.message-content .chat-record': { __vue__: { records$: [{ mid: 'm2' }] } }
    })
    expect(readHistoryMessagesFromPage()).toEqual([
      {
        mid: 'm2',
        style: undefined,
        type: undefined,
        time: undefined,
        text: undefined,
        status: undefined,
        templateId: undefined,
        messageType: undefined,
        bizType: undefined,
        isSelf: undefined,
        extend: undefined,
        dialog: undefined,
        image: undefined
      }
    ])
  })

  it('conversation / selectedFriend：只返回判定用字段', () => {
    stubDocument({
      '.chat-conversation .chat-im.chat-editor': {
        __vue__: { conversation$: { encryptJobId: 'job-1', bothTalked: false, x: 1 } }
      },
      '.chat-conversation': {
        __vue__: { selectedFriend$: { positionName: '前端开发', x: 1 } }
      }
    })

    expect(readConversationFromPage()).toEqual({
      encryptJobId: 'job-1',
      bothTalked: false
    })
    expect(readSelectedFriendFromPage()).toEqual({ positionName: '前端开发' })
  })

  it('节点不存在时返回 null/空数组，不抛序列化错误', () => {
    stubDocument({})
    expect(readUserInfoFromPage()).toBeNull()
    expect(readBossInfoFromPage()).toBeNull()
    expect(readChatListFromPage()).toEqual([])
    expect(readHistoryMessagesFromPage()).toEqual([])
    expect(readConversationFromPage()).toBeNull()
    expect(readSelectedFriendFromPage()).toBeNull()
  })
})
