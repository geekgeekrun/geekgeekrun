import { describe, expect, it, vi } from 'vitest'
import {
  createSimulationProgressReporter,
  SIMULATION_PROGRESS_URL_ENV
} from './simulation-progress.mjs'

function createFetchStub() {
  const calls = []
  const fetchImpl = vi.fn(async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return { ok: true, status: 200 }
  })
  return { fetchImpl, calls }
}

function assertInvariants(snapshot) {
  expect(snapshot.total).toBe(snapshot.completed + snapshot.evaluating + snapshot.pending)
  expect(snapshot.completed).toBe(snapshot.cached + snapshot.fresh)
}

describe('createSimulationProgressReporter', () => {
  it('未注入地址时完全不上报', async () => {
    const { fetchImpl } = createFetchStub()
    const reporter = createSimulationProgressReporter({
      url: '',
      fetchImpl,
      throttleMs: 0
    })
    expect(reporter.enabled).toBe(false)
    reporter.discover(['j1'])
    reporter.startList(['j1'])
    reporter.finishList([{ jobId: 'j1', decision: { status: 'mismatch' }, source: 'fresh' }])
    await reporter.finish()
    expect(fetchImpl).not.toHaveBeenCalled()
    assertInvariants(reporter.snapshot())
    expect(reporter.snapshot()).toMatchObject({ total: 1, completed: 1, fresh: 1 })
  })

  it('列表批次：命中缓存与新请求分别结算，match 回到待评估', async () => {
    const { fetchImpl, calls } = createFetchStub()
    const reporter = createSimulationProgressReporter({
      url: 'http://127.0.0.1:5180/mock/simulation-progress',
      fetchImpl,
      throttleMs: 0
    })

    reporter.discover(['j1', 'j2', 'j3'])
    reporter.startList(['j1', 'j2'])
    reporter.finishList([
      { jobId: 'j1', decision: { status: 'match' }, source: 'cache' },
      { jobId: 'j2', decision: { status: 'mismatch' }, source: 'fresh' }
    ])

    const snapshot = reporter.snapshot()
    expect(snapshot).toMatchObject({
      total: 3,
      evaluating: 0,
      pending: 2,
      completed: 1,
      cached: 0,
      fresh: 1
    })
    assertInvariants(snapshot)
    await reporter.finish()
    expect(calls.at(-1).body).toEqual(snapshot)
  })

  it('详情判定：列表缓存 + 详情新请求仍计入全新评估', async () => {
    const { fetchImpl } = createFetchStub()
    const reporter = createSimulationProgressReporter({
      url: 'http://127.0.0.1:5180/mock/simulation-progress',
      fetchImpl,
      throttleMs: 0
    })

    reporter.discover(['j1'])
    reporter.startList(['j1'])
    reporter.finishList([{ jobId: 'j1', decision: { status: 'match' }, source: 'cache' }])
    reporter.startDetail('j1')
    reporter.finishDetail('j1', { cached: false })

    expect(reporter.snapshot()).toMatchObject({
      total: 1,
      completed: 1,
      fresh: 1,
      cached: 0
    })
    assertInvariants(reporter.snapshot())
  })

  it('全量缓存命中：来自缓存等于已完成', async () => {
    const { fetchImpl } = createFetchStub()
    const reporter = createSimulationProgressReporter({
      url: 'http://127.0.0.1:5180/mock/simulation-progress',
      fetchImpl,
      throttleMs: 0
    })

    reporter.discover(['j1', 'j2'])
    reporter.startList(['j1', 'j2'])
    reporter.finishList([
      { jobId: 'j1', decision: { status: 'mismatch' }, source: 'cache' },
      { jobId: 'j2', decision: { status: 'unknown' }, source: 'cache' }
    ])

    expect(reporter.snapshot()).toMatchObject({
      total: 2,
      completed: 2,
      cached: 2,
      fresh: 0
    })
    assertInvariants(reporter.snapshot())
  })

  it('上报失败只记录日志，不改变计数', async () => {
    const warnings = []
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    })
    const reporter = createSimulationProgressReporter({
      url: 'http://127.0.0.1:5180/mock/simulation-progress',
      fetchImpl,
      throttleMs: 0,
      logger: { warn: (message) => warnings.push(message) }
    })

    reporter.discover(['j1'])
    reporter.startList(['j1'])
    reporter.finishList([{ jobId: 'j1', decision: { status: 'mismatch' }, source: 'fresh' }])
    await reporter.finish()

    expect(warnings.length).toBeGreaterThan(0)
    expect(reporter.snapshot()).toMatchObject({
      total: 1,
      completed: 1,
      fresh: 1
    })
    assertInvariants(reporter.snapshot())
  })

  it('节流期间只安排一次补发，最终 finish 强制发送最新快照', async () => {
    const { fetchImpl, calls } = createFetchStub()
    let current = 0
    const reporter = createSimulationProgressReporter({
      url: 'http://127.0.0.1:5180/mock/simulation-progress',
      fetchImpl,
      throttleMs: 250,
      now: () => current
    })

    reporter.discover(['j1'])
    reporter.startList(['j1'])
    reporter.finishList([{ jobId: 'j1', decision: { status: 'mismatch' }, source: 'fresh' }])
    current = 250
    await reporter.finish()

    expect(calls.length).toBeGreaterThan(0)
    expect(calls.at(-1).body).toMatchObject({ total: 1, completed: 1, fresh: 1 })
    assertInvariants(calls.at(-1).body)
  })

  it('环境变量是唯一启用条件', () => {
    expect(SIMULATION_PROGRESS_URL_ENV).toBe('GEEKGEEKRUN_SIMULATION_PROGRESS_URL')
  })
})
