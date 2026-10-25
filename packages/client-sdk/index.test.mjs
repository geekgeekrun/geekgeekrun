import { describe, it, expect, vi } from 'vitest'
import { createDaemonClient, DaemonRequestError } from './index.mjs'

const okJson = (body) => ({ ok: true, status: 200, json: async () => body })

function makeClient(fetchImpl) {
  return createDaemonClient({ endpoint: 'http://127.0.0.1:1234', token: 'tok', fetchImpl })
}

describe('创建', () => {
  it('缺 endpoint 或 token 直接拒绝', () => {
    expect(() => createDaemonClient({ token: 't' })).toThrow(DaemonRequestError)
    expect(() => createDaemonClient({ endpoint: 'http://x' })).toThrow(DaemonRequestError)
  })
})

describe('请求', () => {
  it('每个请求都带令牌', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okJson({ data: [], pageNo: 1, totalItemCount: 0 }))
    await makeClient(fetchImpl).queryRecords('jobLibrary')
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe('Bearer tok')
  })

  it('分页参数进 query string；不传则不带', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okJson({}))
    const client = makeClient(fetchImpl)
    await client.queryRecords('jobLibrary', { pageNo: 2, pageSize: 50 })
    expect(fetchImpl.mock.calls[0][0]).toBe('http://127.0.0.1:1234/api/records/jobLibrary?pageNo=2&pageSize=50')
    await client.queryRecords('jobLibrary')
    expect(fetchImpl.mock.calls[1][0]).toBe('http://127.0.0.1:1234/api/records/jobLibrary')
  })

  it('路径参数会被转义', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okJson([]))
    await makeClient(fetchImpl).getJobHistoryByEncryptId('a/b?c')
    expect(fetchImpl.mock.calls[0][0]).toContain('/api/records/job-history/a%2Fb%3Fc')
  })

  it('创建运行记录用 POST', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okJson({ id: 1 }))
    await makeClient(fetchImpl).createRunRecord()
    expect(fetchImpl.mock.calls[0][1].method).toBe('POST')
  })

  it('筛选历史/收藏方法带正确路径与 body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okJson([]))
    const client = makeClient(fetchImpl)
    await client.listFilterAssets('history', 'prompt', 20)
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'http://127.0.0.1:1234/api/filter/history?kind=prompt&limit=20'
    )
    await client.saveFilterAsset('favorite', 'regex', { a: 1 })
    expect(fetchImpl.mock.calls[1][0]).toBe('http://127.0.0.1:1234/api/filter/favorite')
    expect(fetchImpl.mock.calls[1][1].method).toBe('POST')
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toEqual({
      kind: 'regex',
      content: { a: 1 }
    })
    await client.useFilterAsset('history', 'a/b')
    expect(fetchImpl.mock.calls[2][0]).toContain('/api/filter/history/a%2Fb/use')
    await client.deleteFilterAsset('favorite', 'x')
    expect(fetchImpl.mock.calls[3][1].method).toBe('DELETE')
  })

  it('非 2xx 抛出带状态码的错误', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) })
    await expect(makeClient(fetchImpl).queryRecords('jobLibrary')).rejects.toMatchObject({
      name: 'DaemonRequestError',
      status: 401
    })
  })

  // 它要能原封不动跑在浏览器里
  it('只依赖 fetch，不碰任何 Node API', async () => {
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync(new URL('./index.mjs', import.meta.url), 'utf-8')
    )
    expect(source).not.toMatch(/from 'node:/)
    expect(source).not.toMatch(/require\(/)
  })
})
