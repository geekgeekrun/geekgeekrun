import { describe, expect, it } from 'vitest'
import {
  JOB_SOURCE_TYPE_LABELS,
  formatJobSourceConfigToFormValue,
  formatJobSourceFormValueToConfig
} from './job-source-model'

describe('job-source-model 职位来源转换', () => {
  it('空配置（首次初始化）只启用「期望」，并按推荐→期望→搜索补全', () => {
    const form = formatJobSourceConfigToFormValue([])
    expect(form.map((it) => it.type)).toEqual(['recommend', 'expect', 'search'])
    expect(form.map((it) => it.enabled)).toEqual([false, true, false])
    expect(form.map((it) => it.label)).toEqual([
      JOB_SOURCE_TYPE_LABELS.recommend,
      JOB_SOURCE_TYPE_LABELS.expect,
      JOB_SOURCE_TYPE_LABELS.search
    ])
  })

  it('已有条目保持顺序，缺失类型追加在后', () => {
    const form = formatJobSourceConfigToFormValue([{ type: 'expect', enabled: true }])
    expect(form.map((it) => it.type)).toEqual(['expect', 'recommend', 'search'])
    expect(form[0].enabled).toBe(true)
    expect(form[1].enabled).toBe(false)
  })

  it('未知类型被过滤，不进入表单', () => {
    const form = formatJobSourceConfigToFormValue([
      { type: 'expect', enabled: true },
      { type: 'legacy-unknown', enabled: true }
    ])
    expect(form.some((it) => it.type === 'legacy-unknown')).toBe(false)
    expect(form.some((it) => it.type === 'expect')).toBe(true)
  })

  it('表单转配置去掉 label，children（搜索关键词）原样保留', () => {
    const form = formatJobSourceConfigToFormValue([])
    const search = form.find((it) => it.type === 'search')!
    search.enabled = true
    search.children = [{ type: 'search-kw', enabled: true, keyword: '前端' }]
    const config = formatJobSourceFormValueToConfig(form)
    const searchConfig = config.find((it) => it.type === 'search') as Record<string, unknown>
    expect(searchConfig.label).toBeUndefined()
    expect(searchConfig.children).toEqual([{ type: 'search-kw', enabled: true, keyword: '前端' }])
    expect(config.find((it) => it.type === 'expect')?.enabled).toBe(true)
  })

  it('来回转换不丢数据', () => {
    const roundTrip = formatJobSourceConfigToFormValue(
      formatJobSourceFormValueToConfig(
        formatJobSourceConfigToFormValue([{ type: 'search', enabled: true }])
      )
    )
    expect(roundTrip.map((it) => it.type)).toEqual(['search', 'recommend', 'expect'])
    expect(roundTrip.find((it) => it.type === 'search')?.enabled).toBe(true)
  })
})
