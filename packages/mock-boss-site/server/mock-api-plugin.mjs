/**
 * Mock 站点的假后端。
 *
 * 请求处理与传输无关：Vite dev server 与正式本地服务都调用
 * `createMockApiHandler()`，避免开发/正式两套路由漂移。
 */
import { loadMockJobs, startDaemonJobRefresh } from './job-source.mjs'
import {
  buildAiDisposition,
  buildFilterPreview,
  readBossConfig
} from './filter-preview.mjs'
import { createAiFilterVerificationService } from './ai-filter-verification.mjs'

const DEFAULT_PAGE_SIZE = 10
const RESPONSE_DELAY_MS = 120
const MAX_BODY_BYTES = 1024 * 1024

const runtimeState = {
  chatRequests: [],
  notSuitRequests: 0
}

const AI_ERROR_MESSAGES = {
  AI_FILTER_NOT_ENABLED: '当前不是 AI 匹配模式，或 Prompt 为空',
  LLM_UNAVAILABLE: '没有可用的大语言模型配置，请先在主界面完成配置',
  NO_VALID_JOBS: '没有可评估的职位',
  DATASET_UNAVAILABLE: '职位数据不可用'
}

function getDataset() {
  try {
    return loadMockJobs()
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

function paginate(list, url, pageSize = DEFAULT_PAGE_SIZE) {
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const size = Math.max(1, Math.min(50, Number(url.searchParams.get('pageSize')) || pageSize))
  const start = (page - 1) * size
  return {
    page,
    pageSize: size,
    list: list.slice(start, start + size),
    hasMore: start + size < list.length
  }
}

function withDelay(fn) {
  setTimeout(fn, RESPONSE_DELAY_MS)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * @param {object} [options]
 * @param {() => object} [options.getDataset]
 * @param {ReturnType<typeof createAiFilterVerificationService>} [options.aiVerification]
 */
export function createMockApiHandler({ getDataset: datasetProvider = getDataset, aiVerification } = {}) {
  async function handle(req, res) {
    if (!req.url) return false
    const url = new URL(req.url, 'http://127.0.0.1')
    const pathname = url.pathname

    // ── AI 验证任务 ──────────────────────────────────────────────
    if (pathname === '/mock/ai-filter-verification/preflight' && req.method === 'POST') {
      if (!aiVerification) {
        sendJson(res, 503, { code: 503, message: 'AI 评估服务未启用' })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { code: 400, message: err instanceof Error ? err.message : String(err) })
        return true
      }
      const result = await aiVerification.preflight({
        jobIds: body?.jobIds,
        useCache: body?.useCache !== false
      })
      if (result.error) {
        sendJson(res, 400, {
          code: 400,
          error: result.error,
          message: AI_ERROR_MESSAGES[result.error] ?? result.error
        })
        return true
      }
      sendJson(res, 200, { code: 0, message: 'Success', zpData: result })
      return true
    }

    if (pathname === '/mock/ai-filter-verification' && req.method === 'POST') {
      if (!aiVerification) {
        sendJson(res, 503, { code: 503, message: 'AI 评估服务未启用' })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { code: 400, message: err instanceof Error ? err.message : String(err) })
        return true
      }
      const result = await aiVerification.createTask({
        jobIds: body?.jobIds,
        scope: body?.scope === 'list' ? 'list' : 'full',
        useCache: body?.useCache !== false
      })
      if (result.error) {
        sendJson(res, 400, {
          code: 400,
          error: result.error,
          message: AI_ERROR_MESSAGES[result.error] ?? result.error
        })
        return true
      }
      sendJson(res, 200, { code: 0, message: 'Success', zpData: result })
      return true
    }

    if (pathname === '/mock/ai-filter-verification/cancel' && req.method === 'POST') {
      if (!aiVerification) {
        sendJson(res, 503, { code: 503, message: 'AI 评估服务未启用' })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { code: 400, message: err instanceof Error ? err.message : String(err) })
        return true
      }
      const result = aiVerification.cancelTask(body?.taskId)
      sendJson(res, 200, { code: 0, message: 'Success', zpData: result })
      return true
    }

    if (pathname === '/mock/ai-filter-verification' && req.method === 'GET') {
      if (!aiVerification) {
        sendJson(res, 503, { code: 503, message: 'AI 评估服务未启用' })
        return true
      }
      if (url.searchParams.get('view') === '1') {
        sendJson(res, 200, {
          code: 0,
          message: 'Success',
          zpData: await aiVerification.getPreviewState()
        })
        return true
      }
      const taskId = url.searchParams.get('taskId') ?? ''
      const task = aiVerification.getTask(taskId)
      if (!task) {
        sendJson(res, 404, { code: 404, message: '评估任务不存在' })
        return true
      }
      sendJson(res, 200, { code: 0, message: 'Success', zpData: task })
      return true
    }

    // 列表卡片筛选预览：复用真实评估器，不写库
    if (pathname === '/mock/filter-preview') {
      const dataset = datasetProvider()
      if (dataset.error) {
        sendJson(res, 503, { code: 503, message: dataset.error })
        return true
      }
      try {
        const modeParam = url.searchParams.get('mode')
        const listMode = ['recommend', 'expect', 'search'].includes(modeParam)
          ? modeParam
          : 'expect'
        const config = readBossConfig()
        const preview = buildFilterPreview(dataset.jobs, config, listMode)
        const aiVerificationState = aiVerification
          ? await aiVerification.getPreviewState()
          : null
        if (aiVerificationState?.jobs) {
          for (const state of Object.values(aiVerificationState.jobs)) {
            state.disposition = buildAiDisposition(state, config, listMode)
          }
        }
        sendJson(res, 200, {
          code: 0,
          message: 'Success',
          zpData: { ...preview, aiVerification: aiVerificationState }
        })
      } catch (err) {
        sendJson(res, 500, {
          code: 500,
          message: err instanceof Error ? err.message : String(err)
        })
      }
      return true
    }

    // E2E / 冒烟用的状态端点，不属于 BOSS 的 wapi 契约
    if (pathname === '/mock/state') {
      const dataset = datasetProvider()
      sendJson(res, 200, {
        source: dataset.error ? 'error' : dataset.source,
        total: dataset.jobs?.length ?? 0,
        error: dataset.error ?? null,
        chatRequests: runtimeState.chatRequests.length,
        notSuitRequests: runtimeState.notSuitRequests,
        lastChatJobId:
          runtimeState.chatRequests[runtimeState.chatRequests.length - 1]?.jobId ?? null
      })
      return true
    }
    if (pathname === '/mock/reset') {
      runtimeState.chatRequests = []
      runtimeState.notSuitRequests = 0
      sendJson(res, 200, { code: 0, message: 'Success', zpData: {} })
      return true
    }

    if (!pathname.startsWith('/wapi/')) return false

    // 登录态：脚本打开页面后必须看到这个响应，否则会判定登录失效
    if (pathname === '/wapi/zpuser/wap/getUserInfo.json') {
      withDelay(() =>
        sendJson(res, 200, {
          code: 0,
          message: 'Success',
          zpData: {
            userId: 'mock-user-0001',
            encryptUserId: 'mock-user-0001',
            name: '求职者',
            email: '',
            phone: '',
            isLogin: true
          }
        })
      )
      return true
    }

    // 推荐列表 / 搜索列表
    if (
      pathname === '/wapi/zpgeek/pc/recommend/job/list.json' ||
      pathname === '/wapi/zpgeek/search/joblist.json'
    ) {
      const dataset = datasetProvider()
      if (dataset.error) {
        sendJson(res, 503, { code: 503, message: dataset.error })
        return true
      }
      let list = dataset.jobs.map((it) => it.listItem)
      if (pathname === '/wapi/zpgeek/search/joblist.json') {
        const keyword = (url.searchParams.get('query') || '').trim().toLowerCase()
        if (keyword) {
          list = list.filter((it) =>
            [it.jobName, it.positionName, it.brandName]
              .filter(Boolean)
              .some((text) => String(text).toLowerCase().includes(keyword))
          )
        }
      }
      const page = paginate(list, url)
      withDelay(() =>
        sendJson(res, 200, {
          code: 0,
          message: 'Success',
          zpData: {
            page: page.page,
            pageSize: page.pageSize,
            hasMore: page.hasMore,
            jobList: page.list
          }
        })
      )
      return true
    }

    // 职位详情
    if (pathname === '/wapi/zpgeek/job/detail.json') {
      const dataset = datasetProvider()
      if (dataset.error) {
        sendJson(res, 503, { code: 503, message: dataset.error })
        return true
      }
      const jobId = url.searchParams.get('jobId') || url.searchParams.get('encryptJobId')
      const matched = dataset.jobs.find((it) => it.listItem.encryptJobId === jobId)
      if (!matched) {
        sendJson(res, 200, { code: 1, message: '职位不存在', zpData: null })
        return true
      }
      withDelay(() =>
        sendJson(res, 200, { code: 0, message: 'Success', zpData: matched.detail })
      )
      return true
    }

    // 立即沟通
    if (pathname === '/wapi/zpgeek/friend/add.json') {
      runtimeState.chatRequests.push({
        jobId: url.searchParams.get('jobId') || '',
        at: new Date().toISOString()
      })
      withDelay(() =>
        sendJson(res, 200, {
          code: 0,
          message: 'Success',
          zpData: { chatRemindDialog: null }
        })
      )
      return true
    }

    // 不合适原因：页面入口在期望推荐的详情页，脚本按 title 选原因
    if (pathname === '/wapi/zpgeek/negativefeedback/reasons.json') {
      withDelay(() =>
        sendJson(res, 200, {
          code: 0,
          message: 'Success',
          zpData: {
            result: [
              { code: 41, text: { content: '职位不合适' } },
              { code: 42, text: { content: '工作城市不合适' } },
              { code: 43, text: { content: '薪资不合适' } },
              { code: 44, text: { content: '公司不合适' } },
              { code: 45, text: { content: 'BOSS活跃度低' } },
              { code: 46, text: { content: '重复推荐' } },
              { code: 47, text: { content: '职位停招/招满' } }
            ]
          }
        })
      )
      return true
    }

    if (pathname === '/wapi/zpgeek/negativefeedback/save.json') {
      runtimeState.notSuitRequests += 1
      withDelay(() => sendJson(res, 200, { code: 0, message: 'Success', zpData: {} }))
      return true
    }

    sendJson(res, 404, { code: 404, message: `mock 未实现：${pathname}` })
    return true
  }

  return handle
}

export function mockBossApiPlugin(options = {}) {
  return {
    name: 'mock-boss-api',
    configureServer(server) {
      const datasetProvider = options.getDataset ?? getDataset
      const aiVerification =
        options.aiVerification ??
        createAiFilterVerificationService({ getDataset: datasetProvider })
      const handler = createMockApiHandler({
        getDataset: datasetProvider,
        aiVerification
      })
      // 开发态也优先用守护进程快照（与正式包同源）：页面首个数据请求等它一次，
      // 避免在快照回来之前先读到随包的兜底数据。
      const jobSource = (process.env.MOCK_JOBS_SOURCE || 'auto').trim().toLowerCase()
      const daemonRefresh =
        jobSource === 'json'
          ? null
          : startDaemonJobRefresh({
              intervalMs: Math.max(1000, Number(process.env.MOCK_JOBS_REFRESH_MS) || 5000),
              jobCount: Math.max(10, Number(process.env.MOCK_JOBS_COUNT) || 300)
            })
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
        const waitForJobs =
          daemonRefresh && (pathname.startsWith('/wapi/') || pathname.startsWith('/mock/'))
        const ready = waitForJobs ? daemonRefresh.ready : Promise.resolve()
        ready.then(() => handler(req, res))
          .then((handled) => {
            if (!handled) next()
          })
          .catch((err) => {
            if (!res.headersSent) {
              sendJson(res, 500, {
                code: 500,
                message: err instanceof Error ? err.message : String(err)
              })
            }
          })
      })
    }
  }
}
