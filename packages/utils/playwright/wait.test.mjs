import { describe, it, expect, vi } from 'vitest'
import { waitForPage } from './wait.mjs'

function createFakeContext(pagesRef) {
  let pageHandler = null
  return {
    pages: vi.fn(() => pagesRef.current),
    on: vi.fn((ev, fn) => {
      if (ev === 'page') pageHandler = fn
    }),
    off: vi.fn(),
    _emitPage: () => pageHandler?.()
  }
}

describe('waitForPage(playwright)', () => {
  it('已有页面命中 predicate 时立即 resolve（从最新页面往前找）', async () => {
    const p1 = { id: 'p1' }
    const p2 = { id: 'p2' }
    const ctx = createFakeContext({ current: [p1, p2] })
    const predicate = vi.fn((p) => p.id === 'p2')

    const result = await waitForPage(ctx, predicate, { polling: 10_000, timeout: 10_000 })
    expect(result).toBe(p2)
    expect(ctx.off).toHaveBeenCalledWith('page', expect.any(Function))
  })

  it('新页面经 context "page" 事件到达时 resolve', async () => {
    const pagesRef = { current: [] }
    const ctx = createFakeContext(pagesRef)
    const target = { id: 'new' }
    const predicate = (p) => p.id === 'new'

    const promise = waitForPage(ctx, predicate, { polling: 10_000, timeout: 10_000 })
    // 初次 check 无命中；随后新页面到达
    pagesRef.current = [target]
    ctx._emitPage()

    await expect(promise).resolves.toBe(target)
  })

  it('超时未命中则 reject 并清理监听', async () => {
    const ctx = createFakeContext({ current: [{ id: 'x' }] })
    const predicate = () => false

    await expect(
      waitForPage(ctx, predicate, { polling: 1000, timeout: 60 })
    ).rejects.toThrow(/waitForPage timeout after 60 ms/)
    expect(ctx.off).toHaveBeenCalledWith('page', expect.any(Function))
  })

  it('predicate 抛错的页面被跳过，不影响其它页面命中', async () => {
    const bad = { id: 'bad' }
    const good = { id: 'good' }
    // 从后往前遍历：先遇到 good（命中），不会碰到 bad；因此让 good 在最后一位、bad 在前
    const ctx = createFakeContext({ current: [bad, good] })
    const predicate = (p) => {
      if (p.id === 'bad') throw new Error('boom')
      return p.id === 'good'
    }

    const result = await waitForPage(ctx, predicate, { polling: 10_000, timeout: 10_000 })
    expect(result).toBe(good)
  })
})
