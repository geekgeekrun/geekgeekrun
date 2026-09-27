import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * 重新拉起本应用时传给 electron 的入口参数前缀。
 *
 * 两条分支的差别是**真实缺陷修复**的结果：开发模式下 `process.argv[1]` 是相对路径
 * `'.'`，透传给 cwd 不同的子进程会解析到错误目录（报「Unable to find Electron app at
 * …\dist\win-unpacked」），故改用绝对的 `app.getAppPath()`；打包模式下入口即可执行
 * 文件自身，必须返回空数组。这两条都值得钉住。
 */

const getAppPath = vi.hoisted(() => vi.fn(() => '/abs/app/root'))
vi.mock('electron', () => ({ app: { getAppPath } }))

import { getReLaunchEntryArgs } from './relaunch-args'

let prevEnv: string | undefined

beforeEach(() => {
  prevEnv = process.env.NODE_ENV
  getAppPath.mockClear()
})

afterEach(() => {
  if (prevEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = prevEnv
})

describe('getReLaunchEntryArgs', () => {
  it('开发模式返回 app.getAppPath() 的**绝对**路径，而不是 argv[1] 的相对 "."', () => {
    process.env.NODE_ENV = 'development'
    expect(getReLaunchEntryArgs()).toEqual(['/abs/app/root'])
    expect(getAppPath).toHaveBeenCalledOnce()
  })

  it('打包模式返回空数组——入口即可执行文件自身', () => {
    process.env.NODE_ENV = 'production'
    expect(getReLaunchEntryArgs()).toEqual([])
    expect(getAppPath).not.toHaveBeenCalled()
  })

  it('NODE_ENV 未设置时按非开发处理', () => {
    delete process.env.NODE_ENV
    expect(getReLaunchEntryArgs()).toEqual([])
  })
})
