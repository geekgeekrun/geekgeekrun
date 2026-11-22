import { describe, expect, it, vi } from 'vitest'
import { createMockRunStateClient } from './mock-preview-run-state'

function createFetchStub() {
  const calls: Array<{ url: string; body: unknown }> = []
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body)) })
    return { ok: true, status: 200 } as Response
  })
  return { fetchImpl, calls }
}

describe('createMockRunStateClient', () => {
  it('预览服务未启动时不发请求', async () => {
    const { fetchImpl } = createFetchStub()
    const client = createMockRunStateClient({
      getBaseUrl: () => null,
      fetchImpl: fetchImpl as unknown as typeof fetch
    })
    await expect(client.setRunning(true)).resolves.toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('置真/置假都发到 simulation-state', async () => {
    const { fetchImpl, calls } = createFetchStub()
    const client = createMockRunStateClient({
      getBaseUrl: () => 'http://127.0.0.1:5180',
      fetchImpl: fetchImpl as unknown as typeof fetch
    })

    await expect(client.setRunning(true)).resolves.toBe(true)
    await expect(client.setRunning(false)).resolves.toBe(true)

    expect(calls).toEqual([
      {
        url: 'http://127.0.0.1:5180/mock/simulation-state',
        body: { running: true }
      },
      {
        url: 'http://127.0.0.1:5180/mock/simulation-state',
        body: { running: false }
      }
    ])
  })

  it('worker 正常退出时置假，自动重启时保持运行态', async () => {
    const { fetchImpl, calls } = createFetchStub()
    const client = createMockRunStateClient({
      getBaseUrl: () => 'http://127.0.0.1:5180',
      fetchImpl: fetchImpl as unknown as typeof fetch
    })

    client.notifyWorkerExited({ restarting: true })
    expect(calls).toHaveLength(0)

    client.notifyWorkerExited({ restarting: false })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].body).toEqual({ running: false })
  })

  it('请求失败只记录日志，不抛出', async () => {
    const warnings: string[] = []
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    })
    const client = createMockRunStateClient({
      getBaseUrl: () => 'http://127.0.0.1:5180',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      logger: { warn: (message) => warnings.push(message) }
    })

    await expect(client.setRunning(true)).resolves.toBe(false)
    expect(warnings[0]).toContain('network down')
  })
})
