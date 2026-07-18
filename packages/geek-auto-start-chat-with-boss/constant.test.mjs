import { describe, it, expect } from 'vitest'
import {
  activeDescList,
  RECOMMEND_JOB_ENTRY_SELECTOR,
  USER_SET_EXPECT_JOB_ENTRIES_SELECTOR,
  SEARCH_BOX_SELECTOR
} from './constant.mjs'

describe('activeDescList', () => {
  it('是数组且首项为空字符串（占位/未知）', () => {
    expect(Array.isArray(activeDescList)).toBe(true)
    expect(activeDescList[0]).toBe('')
  })

  it('共 14 项，末项为“刚刚活跃”', () => {
    expect(activeDescList).toHaveLength(14)
    expect(activeDescList[activeDescList.length - 1]).toBe('刚刚活跃')
  })

  it('包含关键活跃度描述', () => {
    for (const desc of ['今日活跃', '本周活跃', '本月活跃', '半年前活跃']) {
      expect(activeDescList).toContain(desc)
    }
  })

  it('除首项外均为非空字符串', () => {
    for (const desc of activeDescList.slice(1)) {
      expect(typeof desc).toBe('string')
      expect(desc.length).toBeGreaterThan(0)
    }
  })
})

describe('选择器常量', () => {
  it('推荐职位入口选择器', () => {
    expect(RECOMMEND_JOB_ENTRY_SELECTOR).toBe(
      '.c-expect-select a[ka="jobs_recommend_tab_click"]'
    )
  })

  it('用户设置的期望职位条目选择器', () => {
    expect(USER_SET_EXPECT_JOB_ENTRIES_SELECTOR).toBe(
      '.c-expect-select .expect-list .expect-item'
    )
  })

  it('搜索框选择器', () => {
    expect(SEARCH_BOX_SELECTOR).toBe('.c-search-input .search-input-box')
  })
})
