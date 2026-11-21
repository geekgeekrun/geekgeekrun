#!/usr/bin/env node
/**
 * 开发（Vite dev server）与正式（本地服务 bundle）一致性检查。
 *
 * 同一份职位数据与配置下，比较列表、详情、筛选预览与 AI 预检的响应；
 * 忽略端口、时间戳等易变字段。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const repoRoot = path.resolve(packageRoot, '..', '..')
const requireFromPackage = createRequire(path.join(packageRoot, 'package.json'))
const viteBin = path.join(
  path.dirname(requireFromPackage.resolve('vite/package.json')),
  'bin',
  'vite.js'
)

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

const runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-parity-'))
const configDir = path.join(runtimeHome, 'config')
fs.mkdirSync(configDir, { recursive: true })
const bossConfigPath = path.join(runtimeHome, 'boss.json')
const llmConfigPath = path.join(configDir, 'llm.json')
fs.writeFileSync(
  bossConfigPath,
  JSON.stringify({
    ...defaultBossConfig,
    jobFilterMatchType: 'ai',
    jobFilterLlmPrompt: '只看前端开发，工作地北京'
  })
)
fs.writeFileSync(
  llmConfigPath,
  JSON.stringify([
    {
      providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
      providerApiSecret: 'test-secret',
      model: 'test-model'
    }
  ])
)

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolve(address.port))
    })
  })
}

const children = []

function startChild(name, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: packageRoot,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const logs = []
  child.stdout.on('data', (chunk) => logs.push(chunk.toString()))
  child.stderr.on('data', (chunk) => logs.push(chunk.toString()))
  children.push(child)
  return { child, logs, name }
}

async function waitForServer(baseUrl, name, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/mock/state`)
      if (response.ok) return
    } catch {
      // 还没起来
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`${name} 启动超时`)
}

async function fetchJson(baseUrl, pathname, options) {
  const response = await fetch(`${baseUrl}${pathname}`, options)
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // 非 JSON
  }
  return { status: response.status, json, text }
}

function normalize(value) {
  return JSON.parse(
    JSON.stringify(value, (key, item) => {
      if (['loadedAt', 'startedAt', 'port', 'taskId'].includes(key)) return undefined
      return item
    })
  )
}

const devPort = await getFreePort()
const prodPort = await getFreePort()
const dev = startChild('dev', [viteBin, '--host', '127.0.0.1', '--port', String(devPort), '--strictPort'], {
  ELECTRON_RUN_AS_NODE: '1',
  MOCK_JOBS_SOURCE: 'json',
  MOCK_BOSS_CONFIG: bossConfigPath,
  MOCK_LLM_CONFIG: llmConfigPath,
  GEEKGEEKRUN_HOME: runtimeHome
})
const prod = startChild(
  'prod',
  [path.join(packageRoot, 'server-dist', 'production-server.mjs')],
  {
    PORT: String(prodPort),
    MOCK_STATIC_DIR: path.join(packageRoot, 'dist'),
    MOCK_BOSS_CONFIG: bossConfigPath,
    MOCK_LLM_CONFIG: llmConfigPath,
    GEEKGEEKRUN_HOME: runtimeHome
  }
)

try {
  const devUrl = `http://127.0.0.1:${devPort}`
  const prodUrl = `http://127.0.0.1:${prodPort}`
  await Promise.all([waitForServer(devUrl, '开发服务'), waitForServer(prodUrl, '正式服务')])

  const checks = [
    ['/mock/state'],
    ['/wapi/zpgeek/pc/recommend/job/list.json?page=1&pageSize=10'],
    ['/mock/filter-preview?mode=expect']
  ]
  for (const [pathname] of checks) {
    const a = await fetchJson(devUrl, pathname)
    const b = await fetchJson(prodUrl, pathname)
    assert.equal(b.status, a.status, `${pathname} 状态码不一致`)
    assert.deepEqual(normalize(b.json), normalize(a.json), `${pathname} 响应不一致`)
  }

  const list = await fetchJson(
    prodUrl,
    '/wapi/zpgeek/pc/recommend/job/list.json?page=1&pageSize=1'
  )
  const jobId = list.json?.zpData?.jobList?.[0]?.encryptJobId
  assert.ok(jobId, '列表没有职位，无法比较详情')
  const detailPath = `/wapi/zpgeek/job/detail.json?jobId=${encodeURIComponent(jobId)}`
  const detailA = await fetchJson(devUrl, detailPath)
  const detailB = await fetchJson(prodUrl, detailPath)
  assert.deepEqual(normalize(detailB.json), normalize(detailA.json), '职位详情响应不一致')

  const preflightOptions = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jobIds: [jobId] })
  }
  const planA = await fetchJson(
    devUrl,
    '/mock/ai-filter-verification/preflight',
    preflightOptions
  )
  const planB = await fetchJson(
    prodUrl,
    '/mock/ai-filter-verification/preflight',
    preflightOptions
  )
  assert.equal(planB.status, planA.status, 'AI 预检状态码不一致')
  assert.deepEqual(normalize(planB.json), normalize(planA.json), 'AI 预检响应不一致')

  console.log('开发/正式预览服务一致性检查通过')
} catch (err) {
  console.error(err)
  console.error('--- dev logs ---')
  console.error(dev.logs.join(''))
  console.error('--- prod logs ---')
  console.error(prod.logs.join(''))
  process.exitCode = 1
} finally {
  for (const child of children) child.kill()
  fs.rmSync(runtimeHome, { recursive: true, force: true })
}
