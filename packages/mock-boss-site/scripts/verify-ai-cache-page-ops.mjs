#!/usr/bin/env node
/**
 * 验收：模拟运行全量命中 AI 评估缓存时，页面操作仍然全部发生。
 *
 * 起真实 daemon（临时运行时目录）+ mock 正式服务 + 假 LLM，预置 3 个职位的
 * 列表/详情缓存后跑一次 mainLoop：
 * - 列表遍历、打开详情、开聊、标记不合适都必须按判定发生；
 * - 模型请求必须为 0；
 * - 进度最终满足「共 = 已完成」「已完成 = 来自缓存」。
 */
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MarkAsNotSuitOp } from '@geekgeekrun/sqlite-plugin/dist/enums.js'
import {
  buildDetailVerificationJobSnapshot,
  buildListVerificationJobSnapshot,
  buildVerificationCacheEntry,
  createAiFilterVerificationCacheClient,
  readDaemonEndpointFromRuntime
} from '../../geek-auto-start-chat-with-boss/ai-filter-verification-cache.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const repoRoot = path.resolve(packageRoot, '..', '..')
const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'))
const PROMPT = '只看前端开发，工作地北京'
const STOP_MESSAGE = 'STOP_AFTER_TRAVERSE_ALL'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-cache-page-ops-'))
const configDir = path.join(runtimeDir, 'config')
fs.mkdirSync(configDir, { recursive: true })

const bundled = JSON.parse(
  fs.readFileSync(path.join(packageRoot, 'data', 'jobs.json'), 'utf8')
)
const jobs = Array.from(bundled.jobs ?? []).slice(0, 3)
if (jobs.length < 3) throw new Error('内置 jobs.json 不足 3 条，无法验收')

const jobsJsonPath = path.join(runtimeDir, 'jobs.json')
fs.writeFileSync(jobsJsonPath, JSON.stringify({ jobs }))

const defaultBossConfig = JSON.parse(
  fs.readFileSync(
    path.join(
      repoRoot,
      'packages',
      'geek-auto-start-chat-with-boss',
      'default-config-file',
      'boss.json'
    ),
    'utf8'
  )
)
const bossConfigPath = path.join(runtimeDir, 'boss.json')
fs.writeFileSync(
  bossConfigPath,
  JSON.stringify({
    ...defaultBossConfig,
    jobFilterMatchType: 'ai',
    jobFilterLlmPrompt: PROMPT,
    isSageTimeEnabled: false,
    markAsNotActiveSelectedTimeRange: 0,
    jobNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
    jobNotActiveStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
    jobSourceList: [{ type: 'expect', enabled: true }],
    combineRecommendJobFilterType: 1
  })
)

// 假模型：只用来证明「全量缓存命中时一次也没有被调用」
let llmRequests = 0
const llmServer = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => {
    body += chunk.toString()
  })
  req.on('end', () => {
    llmRequests += 1
    const request = JSON.parse(body || '{}')
    const payload = JSON.parse(String(request.messages?.[1]?.content ?? '{}'))
    const decision = Array.isArray(payload.职位列表)
      ? {
          match: payload.职位列表.map((_job, index) => ({
            index,
            score: 88,
            explain: '假模型列表通过'
          })),
          mismatch: [],
          unknown: []
        }
      : { match: true, score: 92, explain: '假模型详情通过' }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }] }))
  })
})
await new Promise((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
const llmPort = llmServer.address().port
const llmConfig = {
  providerCompleteApiUrl: `http://127.0.0.1:${llmPort}/v1/chat/completions`,
  providerApiSecret: 'test-secret',
  model: 'test-model'
}
fs.writeFileSync(path.join(configDir, 'llm.json'), JSON.stringify([llmConfig]))

const mockServerLogs = []
const mockServer = spawn(
  process.execPath,
  [path.join(packageRoot, 'server-dist', 'production-server.mjs')],
  {
    cwd: packageRoot,
    env: {
      ...process.env,
      MOCK_BOSS_CONFIG: bossConfigPath,
      MOCK_RUN_CONFIG: bossConfigPath,
      MOCK_JOBS_SOURCE: 'json',
      MOCK_JOBS_JSON_PATH: jobsJsonPath,
      MOCK_STATIC_DIR: path.join(packageRoot, 'dist'),
      GEEKGEEKRUN_HOME: runtimeDir,
      PORT: '0'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  }
)

let baseUrl = ''
mockServer.stdout.on('data', (chunk) => {
  const text = chunk.toString()
  mockServerLogs.push(text)
  const matched = text.match(/MOCK_PREVIEW_PORT=(\d+)/)
  if (matched) baseUrl = `http://127.0.0.1:${matched[1]}`
})
mockServer.stderr.on('data', (chunk) => mockServerLogs.push(chunk.toString()))

async function waitFor(fn, message, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await fn()) return
    await sleep(200)
  }
  throw new Error(message)
}

await waitFor(() => baseUrl, 'mock 预览服务未启动')
await fetch(`${baseUrl}/mock/reset`, { method: 'POST' })
await fetch(`${baseUrl}/mock/simulation-state`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ running: true })
})

// 起真实 daemon：缓存客户端与 worker 都通过 run/daemon.lock 找到它
const daemonEntry = path.join(repoRoot, 'packages', 'daemon', 'dist', 'index.js')
const daemon = spawn(process.execPath, [daemonEntry, '--keep-alive'], {
  cwd: repoRoot,
  env: { ...process.env, GEEKGEEKRUN_HOME: runtimeDir },
  stdio: ['ignore', 'pipe', 'pipe']
})
const daemonLogs = []
daemon.stdout.on('data', (chunk) => daemonLogs.push(chunk.toString()))
daemon.stderr.on('data', (chunk) => daemonLogs.push(chunk.toString()))

await waitFor(
  async () => {
    const endpoint = readDaemonEndpointFromRuntime(runtimeDir)
    if (!endpoint) return false
    try {
      const response = await fetch(`${endpoint.endpoint}/healthz`)
      return response.ok
    } catch {
      return false
    }
  },
  'daemon 未就绪',
  30000
)

// 预置缓存：job0 列表不通过（标记），job1/job2 列表与详情都通过
const listEntries = jobs.map((job, index) => {
  const decision =
    index === 0
      ? {
          status: 'mismatch',
          reasonType: 'other',
          matchScore: 20,
          explain: '列表缓存不通过',
          reason: '不符合筛选条件',
          shouldMarkNotSuit: true
        }
      : { status: 'match', matchScore: 90, explain: '列表缓存通过' }
  return buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt: PROMPT,
    encryptJobId: job.listItem.encryptJobId,
    jobSnapshot: buildListVerificationJobSnapshot(job.listItem),
    decision
  })
})
const detailEntries = jobs.slice(1).map((job) =>
  buildVerificationCacheEntry({
    stage: 'detail',
    llmConfig,
    prompt: PROMPT,
    encryptJobId: job.listItem.encryptJobId,
    jobSnapshot: buildDetailVerificationJobSnapshot({
      company: job.listItem.brandName,
      jobName: job.detail?.jobInfo?.jobName,
      positionName: job.detail?.jobInfo?.positionName,
      postDescription: job.detail?.jobInfo?.postDescription,
      activeTimeDesc: job.detail?.bossInfo?.activeTimeDesc,
      experience: job.listItem.jobExperience,
      degree: job.listItem.degreeName,
      salary: job.listItem.salaryDesc,
      city: job.listItem.cityName
    }),
    decision: { status: 'match', matchScore: 95, explain: '详情缓存通过' }
  })
)

const cacheClient = createAiFilterVerificationCacheClient({
  readEndpoint: () => readDaemonEndpointFromRuntime(runtimeDir),
  fetchImpl: async (url, init) => {
    const response = await fetch(url, init)
    if (!response.ok) {
      const body = await response.clone().text().catch(() => '')
      console.warn('[cache]', url, response.status, body.slice(0, 1000))
    }
    return response
  },
  logger: { warn: (message) => console.warn(message) }
})
await cacheClient.putMany([...listEntries, ...detailEntries])
const seeded = await cacheClient.getMany([...listEntries, ...detailEntries])
if (seeded.size !== listEntries.length + detailEntries.length) {
  throw new Error(`缓存预置失败：期望 ${listEntries.length + detailEntries.length}，实际 ${seeded.size}`)
}

// worker 在 import 时就读取配置与环境：先设好再动态 import
process.env.GEEKGEEKRUN_HOME = runtimeDir
process.env.GEEKGEEKRUN_MOCK_BOSS_URL = baseUrl
process.env.GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE = bossConfigPath
process.env.GEEKGEEKRUN_DRY_RUN = '1'
process.env.GEEKGEEKRUN_SKIP_LOGIN_CHECK = '1'
process.env.GEEKGEEKRUN_AI_FILTER_CACHE = 'readwrite'
process.env.GEEKGEEKRUN_SIMULATION_PROGRESS_URL = `${baseUrl}/mock/simulation-progress`

let chats = 0
let marks = 0
let detailPayloads = 0
let workerPage = null
const noopHook = () => ({ call() {}, promise: async () => {} })
const hooks = {}
for (const name of [
  'browserInitTestPassed',
  'browserLaunched',
  'pageLoaded',
  'cookieWillSet',
  'newChatWillStartup',
  'jobMatchedWithLlm',
  'noPositionFoundForCurrentJob',
  'errorEncounter',
  'encounterEmptyRecommendJobList',
  'sageTimeEnter',
  'sageTimeExit',
  'userInfoResponse',
  'mainFlowWillLaunch'
]) {
  hooks[name] = noopHook()
}
hooks.pageGotten = {
  call(page) {
    workerPage = page
    page.on('request', (request) => {
      const url = request.url()
      if (url.includes('/wapi/')) console.log('[wapi request]', url)
    })
    page.on('console', (message) => {
      const text = message.text()
      if (text.includes('mock-boss') || text.includes('失败')) {
        console.log('[page console]', text)
      }
    })
    page.on('pageerror', (err) => console.log('[page error]', err.message))
  },
  promise: async () => {}
}
hooks.newChatStartup = {
  call() {},
  promise: async (payload) => {
    chats += 1
    console.log('[hook] newChatStartup', payload?.jobInfo?.encryptId ?? '')
  }
}
hooks.newChatWillStartup = {
  call() {},
  promise: async (payload) => {
    const jobId = payload?.jobInfo?.encryptId ?? ''
    console.log('[hook] newChatWillStartup', jobId)
    try {
      const dom = await workerPage.evaluate(() => ({
        detailId:
          document.querySelector('.job-detail-box')?.__vue__?.data?.jobInfo?.encryptId ?? '',
        chatText: document
          .querySelector('.job-detail-box .op-btn.op-btn-chat')
          ?.innerHTML.trim(),
        greetDialog: Boolean(document.querySelector('.greet-boss-dialog')),
        notSuitDialog: Boolean(document.querySelector('.zp-feedback-dialog')),
        activeCard:
          document.querySelector('.job-card-wrap.active .job-name')?.textContent?.trim() ?? ''
      }))
      console.log('[dom before chat]', JSON.stringify(dom))
    } catch (err) {
      console.log('[dom before chat] failed', err instanceof Error ? err.message : err)
    }
  }
}
hooks.jobMarkedAsNotSuit = {
  call() {},
  promise: async (payload) => {
    marks += 1
    console.log('[hook] jobMarkedAsNotSuit', payload?.jobInfo?.encryptId ?? '')
  }
}
hooks.jobDetailIsGetFromRecommendList = {
  call() {},
  promise: async (payload) => {
    detailPayloads += 1
    console.log('[hook] jobDetailIsGetFromRecommendList', payload?.jobInfo?.encryptId ?? '')
  }
}
hooks.noPositionFoundAfterTraverseAllJob = {
  call() {
    throw new Error(STOP_MESSAGE)
  },
  promise: async () => {
    throw new Error(STOP_MESSAGE)
  }
}

let exitCode = 0
let bundleDir = ''
try {
  const esbuild = requireFromRepo('esbuild')
  bundleDir = fs.mkdtempSync(path.join(packageRoot, '.tmp-cache-ops-'))
  const bundleFile = path.join(bundleDir, 'automation-entry.mjs')
  await esbuild.build({
    entryPoints: [path.join(repoRoot, 'packages/geek-auto-start-chat-with-boss/index.mjs')],
    outfile: bundleFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'silent',
    plugins: [
      {
        name: 'externalize-third-party',
        setup(build) {
          build.onResolve({ filter: /^[^./]/ }, (args) => {
            // 入口点是绝对路径；把它交回默认解析器，不能标记为 external
            if (path.isAbsolute(args.path)) return null
            if (args.path.startsWith('@geekgeekrun/puppeteer-extra-plugin-laodeng')) {
              return { path: args.path, external: true }
            }
            if (args.path.startsWith('@geekgeekrun/')) return null
            return { path: args.path, external: true }
          })
        }
      }
    ]
  })

  const { mainLoop } = await import(pathToFileURL(bundleFile).href)
  try {
    await mainLoop(hooks, { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH })
    throw new Error('mainLoop 在遍历结束时没有返回，不符合预期')
  } catch (err) {
    if (!(err instanceof Error) || err.message !== STOP_MESSAGE) throw err
  }

  const state = await (await fetch(`${baseUrl}/mock/state`)).json()
  const progress = state.simulationProgress ?? {}
  const expectedJobIds = jobs.map((job) => job.listItem.encryptJobId)

  const failures = []
  if (llmRequests !== 0) failures.push(`全量缓存命中仍调用了模型 ${llmRequests} 次`)
  // 预览页加载时会自动打开首个职位详情，所以这里按「职位覆盖」而不是请求次数断言
  for (const jobId of expectedJobIds) {
    if (!(state.detailRequestJobIds ?? []).includes(jobId)) {
      failures.push(`职位 ${jobId} 没有打开详情`)
    }
  }
  if (state.detailRequests < 3) {
    failures.push(`打开详情次数应至少为 3，实际 ${state.detailRequests}`)
  }
  if (state.chatRequests !== 2) failures.push(`开聊次数应为 2，实际 ${state.chatRequests}`)
  if (state.notSuitRequests !== 1) {
    failures.push(`标记不合适次数应为 1，实际 ${state.notSuitRequests}`)
  }
  if (chats !== 2) failures.push(`newChatStartup 触发 ${chats} 次，期望 2`)
  if (marks !== 1) failures.push(`jobMarkedAsNotSuit 触发 ${marks} 次，期望 1`)
  if (detailPayloads !== 3) {
    failures.push(`jobDetailIsGetFromRecommendList 触发 ${detailPayloads} 次，期望 3`)
  }
  if (progress.total !== 3 || progress.completed !== 3) {
    failures.push(`进度总量/已完成应为 3/3，实际 ${progress.total}/${progress.completed}`)
  }
  if (progress.cached !== 3 || progress.fresh !== 0) {
    failures.push(`进度缓存/全新应为 3/0，实际 ${progress.cached}/${progress.fresh}`)
  }
  if (progress.evaluating !== 0 || progress.pending !== 0) {
    failures.push(
      `进度正在评估/待评估应为 0/0，实际 ${progress.evaluating}/${progress.pending}`
    )
  }
  if (failures.length) throw new Error(failures.join('\n'))

  console.log('全量缓存命中时页面操作验收通过')
  console.log(
    JSON.stringify(
      {
        detailRequests: state.detailRequests,
        chatRequests: state.chatRequests,
        notSuitRequests: state.notSuitRequests,
        progress,
        llmRequests
      },
      null,
      2
    )
  )
} catch (err) {
  console.error('[verify-ai-cache-page-ops] 失败：', err instanceof Error ? err.stack : err)
  try {
    const state = await (await fetch(`${baseUrl}/mock/state`)).json()
    console.error('[mock state]', JSON.stringify(state))
  } catch {
    // ignore
  }
  if (workerPage) {
    try {
      console.error('[worker url]', workerPage.url())
      await workerPage.screenshot({ path: path.join(os.tmpdir(), 'ggr-cache-ops-failure.png') })
      console.error('[worker screenshot]', path.join(os.tmpdir(), 'ggr-cache-ops-failure.png'))
    } catch (screenshotError) {
      console.error('[worker screenshot failed]', screenshotError)
    }
  }
  console.error('[mock logs]', mockServerLogs.join(''))
  console.error('[daemon logs]', daemonLogs.join(''))
  exitCode = 1
} finally {
  try {
    daemon.kill()
  } catch {
    // ignore
  }
  try {
    mockServer.kill()
  } catch {
    // ignore
  }
  try {
    llmServer.close()
  } catch {
    // ignore
  }
  for (const dir of [runtimeDir, bundleDir]) {
    if (!dir) continue
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}

process.exit(exitCode)
