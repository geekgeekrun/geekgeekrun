import { describe, it, expect } from 'vitest'
import { DEFAULT_BOSS_ORIGIN, resolveBossSite } from './mock-site.mjs'

describe('resolveBossSite', () => {
  it('默认指向真实站点', () => {
    const site = resolveBossSite({})
    expect(site.isMock).toBe(false)
    expect(site.baseUrl).toBe(DEFAULT_BOSS_ORIGIN)
    expect(site.pageUrl('/web/geek/jobs')).toBe('https://www.zhipin.com/web/geek/jobs')
    expect(site.isUrl('https://www.zhipin.com/wapi/zpgeek/job/detail.json?jobId=1', '/wapi/zpgeek/job/detail.json')).toBe(true)
  })

  it('设置 mock 地址后，页面与接口都走本地根', () => {
    const site = resolveBossSite({ GEEKGEEKRUN_MOCK_BOSS_URL: 'http://127.0.0.1:5180/' })
    expect(site.isMock).toBe(true)
    expect(site.baseUrl).toBe('http://127.0.0.1:5180')
    expect(site.pageUrl('/web/geek/jobs')).toBe('http://127.0.0.1:5180/web/geek/jobs')
    expect(site.isUrl('http://127.0.0.1:5180/wapi/zpgeek/friend/add.json?jobId=x', '/wapi/zpgeek/friend/add.json')).toBe(true)
  })

  it('mock 模式下仍兼容真实域名的响应判断', () => {
    const site = resolveBossSite({ GEEKGEEKRUN_MOCK_BOSS_URL: 'http://127.0.0.1:5180' })
    expect(site.isUrl('https://www.zhipin.com/wapi/zpuser/wap/getUserInfo.json', '/wapi/zpuser/wap/getUserInfo.json')).toBe(true)
    expect(site.isUrl('https://example.com/wapi/zpuser/wap/getUserInfo.json', '/wapi/zpuser/wap/getUserInfo.json')).toBe(false)
  })

  it('支持带路径前缀的 mock 地址', () => {
    const site = resolveBossSite({ GEEKGEEKRUN_MOCK_BOSS_URL: 'https://mock.local/boss/' })
    expect(site.baseUrl).toBe('https://mock.local/boss')
    expect(site.pageUrl('/web/geek/jobs')).toBe('https://mock.local/boss/web/geek/jobs')
  })

  it('非法地址要报错，而不是静默退回真实站点', () => {
    expect(() => resolveBossSite({ GEEKGEEKRUN_MOCK_BOSS_URL: 'not a url' })).toThrow(/GEEKGEEKRUN_MOCK_BOSS_URL/)
  })
})
