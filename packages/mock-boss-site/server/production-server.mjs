/**
 * 随安装包发布的本地预览服务。
 *
 * 提供 mock 静态页面、`/wapi` 假后端与 AI 验证端点；职位数据优先向 daemon
 * 请求只读快照，失败时回退随包分发的 `data/jobs.json`。只绑定回环地址。
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMockApiHandler } from './mock-api-plugin.mjs'
import { createAiFilterVerificationService } from './ai-filter-verification.mjs'
import { buildDataset, buildJobs, readBundledJobs, resolveRuntimeHome } from './job-source.mjs'
import { readDaemonEndpointFromRuntime } from '../../geek-auto-start-chat-with-boss/ai-filter-verification-cache.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const staticDir = process.env.MOCK_STATIC_DIR?.trim() || path.resolve(here, '..', 'dist')
const port = Number(process.env.PORT) || 0
const jobCount = Math.max(10, Number(process.env.MOCK_JOBS_COUNT) || 300)
const refreshIntervalMs = Math.max(1000, Number(process.env.MOCK_JOBS_REFRESH_MS) || 5000)

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
}

let dataset = buildDataset(readBundledJobs(), { source: 'json' })
let refreshing = false

function refreshDataset() {
  if (refreshing) return
  const endpoint = readDaemonEndpointFromRuntime(resolveRuntimeHome())
  if (!endpoint) return
  refreshing = true
  fetch(`${endpoint.endpoint}/api/preview/job-snapshots?limit=${jobCount}`, {
    headers: { authorization: `Bearer ${endpoint.token}` }
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      const rows = Array.isArray(data?.rows) ? data.rows : []
      if (!rows.length) return
      const jobs = buildJobs(rows, jobCount)
      if (jobs.length) dataset = buildDataset(jobs, { source: 'daemon' })
    })
    .catch(() => {
      // 守护进程不可达时继续用随包数据
    })
    .finally(() => {
      refreshing = false
    })
}

refreshDataset()
setInterval(refreshDataset, refreshIntervalMs).unref?.()

const aiVerification = createAiFilterVerificationService({ getDataset: () => dataset })
const handleMockApi = createMockApiHandler({ getDataset: () => dataset, aiVerification })

function resolveStaticFile(pathname) {
  const decoded = decodeURIComponent(pathname)
  const shouldFallback =
    decoded === '/' ||
    decoded === '/web/geek/jobs' ||
    !path.extname(decoded)
  const candidate = path.join(staticDir, shouldFallback ? 'index.html' : decoded)
  const normalized = path.normalize(candidate)
  if (!normalized.startsWith(path.normalize(staticDir))) return null
  if (!fs.existsSync(normalized) || fs.statSync(normalized).isDirectory()) {
    return path.join(staticDir, 'index.html')
  }
  return normalized
}

function serveStatic(req, res, url) {
  const filePath = resolveStaticFile(url.pathname)
  if (!filePath || !fs.existsSync(filePath)) {
    res.statusCode = 404
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('Not Found')
    return
  }
  res.statusCode = 200
  res.setHeader(
    'Content-Type',
    MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  )
  res.setHeader('Cache-Control', 'no-store')
  fs.createReadStream(filePath)
    .on('error', () => {
      if (!res.headersSent) res.statusCode = 500
      res.end()
    })
    .pipe(res)
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  Promise.resolve(handleMockApi(req, res))
    .then((handled) => {
      if (!handled) serveStatic(req, res, url)
    })
    .catch((err) => {
      if (res.headersSent) return
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify({
          code: 500,
          message: err instanceof Error ? err.message : String(err)
        })
      )
    })
})

server.listen(port, '127.0.0.1', () => {
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  console.log(`[mock-preview] listening on http://127.0.0.1:${actualPort}`)
  console.log(`MOCK_PREVIEW_PORT=${actualPort}`)
})

function shutdown() {
  server.close(() => process.exit(0))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
