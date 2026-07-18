import { describe, it, expect } from 'vitest'
import { messageForSaveFilter } from './chat-list'

// 构造满足「基本可保存」条件的消息，测试时按需覆盖字段
const baseTextMessage = () => ({
  status: 1,
  templateId: 1,
  messageType: 'text',
  extend: {}
})

describe('common/utils/chat-list messageForSaveFilter', () => {
  it('普通文本消息应保留', () => {
    expect(messageForSaveFilter(baseTextMessage())).toBe(true)
  })

  it.each(['text', 'sticker', 'image', 'sound', 'comDesc'])(
    '受支持的消息类型 %s 应保留',
    (messageType) => {
      expect(messageForSaveFilter({ ...baseTextMessage(), messageType })).toBe(true)
    }
  )

  it('status === 3 的系统通知应过滤', () => {
    expect(messageForSaveFilter({ ...baseTextMessage(), status: 3 })).toBe(false)
  })

  it('templateId !== 1 的系统通知应过滤', () => {
    expect(messageForSaveFilter({ ...baseTextMessage(), templateId: 2 })).toBe(false)
  })

  it('携带 greetingQuestionAnswer 的自动招呼应过滤', () => {
    expect(
      messageForSaveFilter({
        ...baseTextMessage(),
        extend: { greetingQuestionAnswer: 'auto' }
      })
    ).toBe(false)
  })

  it('extend 缺失（undefined）时仍按普通文本保留', () => {
    const msg = baseTextMessage()
    // @ts-expect-error 故意删除以覆盖可选链分支
    delete msg.extend
    expect(messageForSaveFilter(msg)).toBe(true)
  })

  it('未在白名单内的消息类型应过滤', () => {
    expect(messageForSaveFilter({ ...baseTextMessage(), messageType: 'unknown' })).toBe(false)
  })

  it.each([0, 1, 2, 8, 11, 12, 14, 17, 33])(
    'dialog 类型 type=%i（简历/电话/地图等）应保留',
    (type) => {
      expect(
        messageForSaveFilter({
          status: 1,
          templateId: 1,
          messageType: 'dialog',
          dialog: { type }
        })
      ).toBe(true)
    }
  )

  it('dialog 但 type 不在白名单应过滤', () => {
    expect(
      messageForSaveFilter({
        status: 1,
        templateId: 1,
        messageType: 'dialog',
        dialog: { type: 99 }
      })
    ).toBe(false)
  })

  it('dialog 缺失 dialog 对象时应过滤（可选链兜底）', () => {
    expect(
      messageForSaveFilter({
        status: 1,
        templateId: 1,
        messageType: 'dialog'
      })
    ).toBe(false)
  })
})
