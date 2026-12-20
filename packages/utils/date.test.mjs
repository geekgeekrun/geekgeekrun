import { describe, it, expect } from 'vitest'
import { transformUtcDateToLocalDate } from './date.mjs'

describe('transformUtcDateToLocalDate', () => {
  it('返回合法 dayjs 对象', () => {
    const d = transformUtcDateToLocalDate('2024-01-01T00:00:00Z')
    expect(d.isValid()).toBe(true)
  })

  it('保留时间瞬时（本地化不改变绝对时刻）', () => {
    const d = transformUtcDateToLocalDate('2024-01-01T00:00:00Z')
    expect(d.valueOf()).toBe(Date.UTC(2024, 0, 1, 0, 0, 0))
  })

  it('无时区标记的字符串按 UTC 解析', () => {
    const d = transformUtcDateToLocalDate('2024-06-15 08:30:00')
    expect(d.valueOf()).toBe(Date.UTC(2024, 5, 15, 8, 30, 0))
  })
})
