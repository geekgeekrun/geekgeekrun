import { describe, expect, it } from 'vitest'
import {
  CLAUSE_COUNT,
  agreementToastText,
  clearUnread,
  evaluateAgreement,
  getUnreadIndexes,
  markUnread
} from './agreement.ts'

const allChecked = () => Array.from({ length: CLAUSE_COUNT }, () => true)

describe('agreement', () => {
  it('全部勾选时放行', () => {
    expect(evaluateAgreement(allChecked())).toEqual({ ok: true, unreadIndexes: [] })
  })

  it('列出未勾选条款的下标', () => {
    const checked = allChecked()
    checked[1] = false
    checked[7] = false
    expect(getUnreadIndexes(checked)).toEqual([1, 7])
    expect(evaluateAgreement(checked)).toEqual({ ok: false, unreadIndexes: [1, 7] })
  })

  it('高亮映射与逐条清除', () => {
    const unread = markUnread([0, 3, 9])
    expect(Object.keys(unread).sort()).toEqual(['0', '3', '9'])
    const cleared = clearUnread(unread, 3)
    expect(cleared).toEqual({ 0: true, 9: true })
    expect(unread).toEqual({ 0: true, 3: true, 9: true })
  })

  it('已清除过的下标不会产生新对象', () => {
    const unread = markUnread([2])
    expect(clearUnread(unread, 5)).toBe(unread)
  })

  it('提示文案带未勾选条数', () => {
    expect(agreementToastText(4)).toBe('您还有4条没有读完，读完就打勾标记一下吧')
  })
})
