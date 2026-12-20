#!/usr/bin/env node
/**
 * 预览页 AI 评估交互验收（不调用模型）。
 *
 * 用临时 boss.json / llm.json 起正式本地服务，真实浏览器验证：
 * - AI 模式出现多选与工具栏；正则模式隐藏
 * - 勾选多个职位后显示已选数量
 * - 「AI 评估所选」打开确认弹窗，展示缓存命中与预计调用数
 * - 取消后弹窗关闭，不发起模型请求
 * - 模拟运行期间工具栏切换为只读进度视图（不拦截点击、75% 透明度），结束后恢复
 */
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const repoRoot = path.resolve(packageRoot, '..', '..')
const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'))
const { chromium } = requireFromRepo('playwright')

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

const runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-ai-verify-ui-'))
const configDir = path.join(runtimeHome, 'config')
fs.mkdirSync(configDir, { recursive: true })
const bossConfigPath = path.join(runtimeHome, 'boss.json')
const runBossConfigPath = path.join(runtimeHome, 'run-boss.json')
const aiBossConfig = {
  ...defaultBossConfig,
  jobFilterMatchType: 'ai',
  jobFilterLlmPrompt: '只看前端开发，工作地北京'
}
fs.writeFileSync(bossConfigPath, JSON.stringify(aiBossConfig))
// 运行快照：模拟运行期间预览读它，验证它与 MOCK_BOSS_CONFIG 不是同一份
fs.writeFileSync(runBossConfigPath, JSON.stringify(aiBossConfig))
// 本地模型 stub：列表全部 match，详情也 match；不访问外网
const llmServer = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => {
    body += chunk.toString()
  })
  req.on('end', () => {
    const request = JSON.parse(body || '{}')
    const payload = JSON.parse(String(request.messages?.[1]?.content ?? '{}'))
    const decision = Array.isArray(payload.职位列表)
      ? {
          match: payload.职位列表.map((_job, index) => ({
            index,
            score: 88,
            explain: 'stub 列表通过'
          })),
          mismatch: [],
          unknown: []
        }
      : { match: true, score: 92, explain: 'stub 详情通过' }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }] }))
  })
})
await new Promise((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
const llmPort = llmServer.address().port
fs.writeFileSync(
  path.join(configDir, 'llm.json'),
  JSON.stringify([
    {
      providerCompleteApiUrl: `http://127.0.0.1:${llmPort}/v1/chat/completions`,
      providerApiSecret: 'test-secret',
      model: 'test-model'
    }
  ])
)

const server = spawn(
  process.execPath,
  [path.join(packageRoot, 'server-dist', 'production-server.mjs')],
  {
    cwd: packageRoot,
    env: {
      ...process.env,
      MOCK_BOSS_CONFIG: bossConfigPath,
      MOCK_RUN_CONFIG: runBossConfigPath,
      MOCK_STATIC_DIR: path.join(packageRoot, 'dist'),
      GEEKGEEKRUN_HOME: runtimeHome,
      MOCK_JOBS_COUNT: '50',
      PORT: '0'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  }
)

let baseUrl = ''
const serverLogs = []
server.stdout.on('data', (chunk) => {
  const text = chunk.toString()
  serverLogs.push(text)
  const matched = text.match(/MOCK_PREVIEW_PORT=(\d+)/)
  if (matched) baseUrl = `http://127.0.0.1:${matched[1]}`
})
server.stderr.on('data', (chunk) => serverLogs.push(chunk.toString()))

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function waitFor(fn, message, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await fn()) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(message)
}

async function postJson(pathname, body) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!response.ok) {
    throw new Error(`${pathname} 返回 ${response.status}`)
  }
  return response.json()
}

async function main() {
  await waitFor(() => baseUrl, '本地预览服务未启动')
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()
    await page.goto(`${baseUrl}/web/geek/jobs?live=1`, { waitUntil: 'networkidle' })

    await page.waitForSelector('.job-card-box', { timeout: 15000 })
    await page.waitForSelector('.ai-verify-toolbar', { timeout: 15000 })
    assert(
      (await page.$$('.ai-select-box')).length >= 2,
      'AI 模式下职位卡片应显示多选框'
    )
    assert(
      await page.$eval('.ai-verify-cache-option input', (el) => el.checked),
      '「使用缓存结果」应默认勾选'
    )

    const boxes = await page.$$('.ai-select-box input')
    await boxes[0].click()
    await boxes[1].click()
    await waitFor(
      async () =>
        (await page.$eval('.ai-verify-selected', (el) => el.textContent.trim())) ===
        '已选 2 个',
      '勾选两个职位后已选数量不正确'
    )

    await page.click('.ai-verify-button')
    await page.waitForSelector('.ai-confirm-dialog', { timeout: 10000 })
    const dialogText = await page.$eval('.ai-confirm-dialog', (el) => el.textContent)
    assert(dialogText.includes('会消耗模型额度'), '确认弹窗应提示消耗模型额度')
    assert(dialogText.includes('缓存命中'), '确认弹窗应展示缓存命中数')
    assert(dialogText.includes('预计新增模型调用'), '确认弹窗应展示预计调用数')

    await page.click('.ai-confirm-cancel')
    await waitFor(
      async () => !(await page.$('.ai-confirm-dialog')),
      '取消后确认弹窗应关闭'
    )
    assert(
      (await page.$eval('.ai-verify-selected', (el) => el.textContent.trim())) ===
        '已选 2 个',
      '关闭弹窗后应保留选择'
    )

    // 未勾选「使用缓存结果」时不应展示「缓存命中 0 个」，详情调用应说明待定
    await page.click('.ai-verify-cache-option input')
    await page.click('.ai-verify-button')
    await page.waitForSelector('.ai-confirm-dialog', { timeout: 10000 })
    const noCacheText = await page.$eval('.ai-confirm-dialog', (el) => el.textContent)
    assert(!noCacheText.includes('缓存命中'), '未勾选缓存时不应展示缓存命中数')
    assert(!noCacheText.includes('详情 0 次'), '未勾选缓存时不应把详情调用固定为 0 次')
    assert(
      noCacheText.includes('详情调用待列表判定后确定'),
      '未勾选缓存时应说明详情调用待定'
    )
    await page.click('.ai-confirm-cancel')
    await waitFor(
      async () => !(await page.$('.ai-confirm-dialog')),
      '取消后确认弹窗应关闭'
    )
    await page.click('.ai-verify-cache-option input') // 恢复默认勾选

    // 真正发起一次评估：模型走本地 stub，不访问外网
    await page.click('.ai-verify-button')
    await page.waitForSelector('.ai-confirm-dialog', { timeout: 10000 })
    await page.click('.ai-confirm-start')
    await waitFor(
      async () => Boolean(await page.$('.mock-tag-success')),
      '评估完成后卡片应显示 AI 通过',
      30000
    )
    assert(
      (await page.$eval('.ai-verify-selected', (el) => el.textContent.trim())) ===
        '已选 2 个',
      '评估过程中应保留选择'
    )

    // 卡片标签与正则模式一致：先看 AI 匹配度，再看处置；详情见解不落在卡片上
    await waitFor(
      async () => {
        const texts = await page.$$eval('.job-card-box', (cards) =>
          cards.map((card) => card.textContent ?? '')
        )
        return texts.some(
          (text) => text.includes('AI匹配度：92%') && text.includes('🍀 开聊')
        )
      },
      '详情判定通过后卡片应显示 AI匹配度 与开聊处置',
      30000
    )

    // Prompt 变化：旧结果回到待评估，出现提示，选择仍保留
    fs.writeFileSync(
      bossConfigPath,
      JSON.stringify({
        ...defaultBossConfig,
        jobFilterMatchType: 'ai',
        jobFilterLlmPrompt: '只看后端开发，工作地上海'
      })
    )
    await waitFor(
      async () => {
        const banner = await page.$('.ai-verify-banner')
        if (!banner) return false
        const text = await page.$eval('.ai-verify-banner', (el) => el.textContent)
        return text.includes('Prompt 已变更')
      },
      'Prompt 变化后应提示需要重新评估',
      20000
    )
    assert(
      (await page.$eval('.ai-verify-selected', (el) => el.textContent.trim())) ===
        '已选 2 个',
      'Prompt 变化后应保留选择'
    )

    // 模拟运行：工具栏切换为只读进度视图，点击穿透；结束后恢复
    await postJson('/mock/simulation-state', { running: true })
    await postJson('/mock/simulation-progress', {
      evaluating: 2,
      pending: 3,
      completed: 5,
      total: 10,
      cached: 2,
      fresh: 3
    })
    await waitFor(
      async () => Boolean(await page.$('.ai-run-progress')),
      '运行态应显示只读进度视图',
      10000
    )
    assert(!(await page.$('.ai-verify-toolbar')), '运行态不应渲染可交互工具栏')
    const progressView = await page.$eval('.ai-run-progress', (el) => {
      const style = getComputedStyle(el)
      return {
        text: el.textContent ?? '',
        pointerEvents: style.pointerEvents,
        opacity: style.opacity
      }
    })
    assert(
      progressView.pointerEvents === 'none',
      `进度视图应设置 pointer-events: none，实际 ${progressView.pointerEvents}`
    )
    assert(
      Number(progressView.opacity) === 0.75,
      `进度视图透明度应为 0.75，实际 ${progressView.opacity}`
    )
    for (const text of [
      'AI评估',
      '正在评估 2 个',
      '待评估 3 个',
      '已完成 5 个',
      '共 10 个',
      '来自缓存 2 个',
      '全新评估 3 个'
    ]) {
      assert(progressView.text.includes(text), `进度视图缺少「${text}」`)
    }
    assert(
      (await page.$$('.ai-run-progress button, .ai-run-progress input, .ai-run-progress a'))
        .length === 0,
      '进度视图不应包含任何可交互控件'
    )

    await postJson('/mock/simulation-state', { running: false })
    await waitFor(
      async () => Boolean(await page.$('.ai-verify-toolbar')),
      '运行结束后应恢复可交互工具栏',
      10000
    )
    assert(
      (await page.$eval('.ai-verify-selected', (el) => el.textContent.trim())) ===
        '已选 2 个',
      '运行结束后应保留选中项'
    )

    // 切回正则模式：配置页会重写临时 boss.json，预览轮询后工具栏应消失
    fs.writeFileSync(
      bossConfigPath,
      JSON.stringify({
        ...defaultBossConfig,
        jobFilterMatchType: 'regex',
        jobFilterLlmPrompt: ''
      })
    )
    await waitFor(
      async () => !(await page.$('.ai-verify-toolbar')),
      '切回正则模式后不应显示 AI 评估工具栏',
      20000
    )

    console.log('AI 评估预览交互验收通过')
  } finally {
    await browser.close()
  }
}

main()
  .catch((err) => {
    console.error(err)
    console.error(serverLogs.join(''))
    process.exitCode = 1
  })
  .finally(() => {
    server.kill()
    llmServer.close()
    fs.rmSync(runtimeHome, { recursive: true, force: true })
  })
