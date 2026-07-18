import { describe, it, expect } from 'vitest'
import path from 'node:path'
import os from 'node:os'
import { cacheDir } from './constant'

describe('constant.cacheDir', () => {
  it('指向 homedir 下的 .geekgeekrun/cache', () => {
    expect(cacheDir).toBe(path.join(os.homedir(), '.geekgeekrun', 'cache'))
  })

  it('以 cache 结尾且包含 .geekgeekrun', () => {
    expect(cacheDir.endsWith(path.join('.geekgeekrun', 'cache'))).toBe(true)
  })
})
