/**
 * 守护进程的客户端 SDK。
 *
 * 无构建步骤、只用 `fetch` 与 `WebSocket`——**不碰任何 Node API**。这是刻意的：
 * 它要能原封不动地跑在渲染层里，而渲染层将来会跑在浏览器中。
 *
 * 访问端点与令牌由调用方**注入**，SDK 不自己去找。渲染层拿不到（也不该拿到）
 * 锁文件——发现服务地址是主进程的职责；浏览器里根本没有锁文件这回事。
 */

export class DaemonRequestError extends Error {
  constructor(message, { status } = {}) {
    super(message)
    this.name = 'DaemonRequestError'
    this.status = status
  }
}

/**
 * @param {object} params
 * @param {string} params.endpoint 形如 `http://127.0.0.1:54321`
 * @param {string} params.token
 * @param {typeof fetch} [params.fetchImpl] 仅测试用
 */
export function createDaemonClient({ endpoint, token, fetchImpl } = {}) {
  if (!endpoint || !token) {
    throw new DaemonRequestError('创建客户端需要 endpoint 与 token')
  }
  const doFetch = fetchImpl ?? globalThis.fetch

  async function request(path, { method = 'GET', body } = {}) {
    const res = await doFetch(`${endpoint}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    if (!res.ok) {
      throw new DaemonRequestError(`守护进程返回 ${res.status}：${path}`, { status: res.status })
    }
    return res.json()
  }

  return {
    /**
     * 分页查询。`name` 取 `autoStartChatRecord` / `markAsNotSuitRecord` /
     * `jobLibrary` / `companyLibrary` / `bossLibrary`。
     */
    queryRecords(name, { pageNo, pageSize } = {}) {
      const query = new URLSearchParams()
      if (pageNo) query.set('pageNo', String(pageNo))
      if (pageSize) query.set('pageSize', String(pageSize))
      const suffix = query.toString() ? `?${query}` : ''
      return request(`/api/records/${encodeURIComponent(name)}${suffix}`)
    },

    getJobHistoryByEncryptId(encryptJobId) {
      return request(`/api/records/job-history/${encodeURIComponent(encryptJobId)}`)
    },

    listFilterAssets(scope, kind, limit = 200) {
      const query = new URLSearchParams({ kind, limit: String(limit) })
      return request(`/api/filter/${encodeURIComponent(scope)}?${query}`)
    },

    saveFilterAsset(scope, kind, content) {
      return request(`/api/filter/${encodeURIComponent(scope)}`, {
        method: 'POST',
        body: { kind, content }
      })
    },

    useFilterAsset(scope, id) {
      return request(`/api/filter/${encodeURIComponent(scope)}/${encodeURIComponent(id)}/use`, {
        method: 'POST'
      })
    },

    deleteFilterAsset(scope, id) {
      return request(`/api/filter/${encodeURIComponent(scope)}/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      })
    },

    createRunRecord() {
      return request('/api/records/run-record', { method: 'POST' })
    },

    health() {
      return request('/healthz')
    }
  }
}
