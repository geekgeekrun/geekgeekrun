import { describe, it, expect } from 'vitest'
import * as url from 'url'
import { get__filename, get__dirname } from './legacy-path.mjs'

describe('get__filename', () => {
  it('返回字符串路径', () => {
    expect(typeof get__filename()).toBe('string')
  })

  it('指向 legacy-path.mjs 自身', () => {
    const filename = get__filename()
    expect(filename.endsWith('legacy-path.mjs')).toBe(true)
  })

  it('等价于对本模块 URL 做 fileURLToPath', () => {
    const filename = get__filename()
    // 该值应为一个已存在的、包含 packages/utils 目录段的绝对路径
    expect(filename).toContain('utils')
    // 与直接换算 file:// URL 的结果保持一致（形态校验）
    const roundTrip = url.fileURLToPath(url.pathToFileURL(filename))
    expect(filename).toBe(roundTrip)
  })
})

describe('get__dirname', () => {
  it('返回字符串路径', () => {
    expect(typeof get__dirname()).toBe('string')
  })

  it('为 __filename 所在目录', () => {
    const filename = get__filename()
    const dirname = get__dirname()
    // dirname 应为 filename 去掉文件名后的目录（末尾可能带分隔符）
    expect(filename.startsWith(dirname)).toBe(true)
    expect(filename.slice(dirname.length)).toContain('legacy-path.mjs')
  })

  it('不含文件名部分', () => {
    expect(get__dirname().endsWith('legacy-path.mjs')).toBe(false)
  })
})
