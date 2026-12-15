#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import minimist from 'minimist'
import { writeFileAtomicSync } from '@geekgeekrun/utils/atomic-json.mjs'
import { listCities, loadLiveCityMaps, FILTER_CODE_CATALOG } from './city-resolver.mjs'
import { positionOptions } from './search-source.mjs'
import { summarizeJobs } from '../ui/src/common/job-summary-engine.mjs'
import { buildJobOptimizationPrompt, formatJobSummaryMarkdown } from '../ui/src/common/job-summary-report.mjs'
import { BOSS_USER_INFO_URL, cookieHeaderFor, interpretUserInfoResponse } from '../ui/src/common/boss-login.mjs'
import { findFallbackChromiumExecutable } from '../ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/browser-candidates.mjs'
import {
  buildCollectConfigFromCli,
  importJobsIntoDb,
  loadJobFileRecords,
  mergeListAndDetailRows,
  queryDbJobs,
  writeExportFile
} from './cli-lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../..')

// Lazy-loaded so importing cli.mjs does not eagerly evaluate data-location.mjs
// or freeze GEEKGEEKRUN_RUNTIME_DIR before a command actually needs runtime paths.
async function loadRuntimeUtils() {
  return import('./runtime-file-utils.mjs')
}

function normalizeCompanyArg(value) {
  if (Array.isArray(value)) return value.map(v => String(v ?? '').trim()).filter(Boolean).join(',')
  return typeof value === 'string' ? value : ''
}

function printHelp(stdout) {
  stdout(`GeekGeekRun CLI (ggr) — 原生 BOSS 采集、分析、跨轮对比与导入导出工具

用法:
  pnpm ggr -- <命令> [选项]
  node packages/geek-auto-start-chat-with-boss/cli.mjs <命令> [选项]

命令:
  check [--offline] [--json]               检查 Node、浏览器(Chrome/Chromium/Edge)、数据库与 BOSS 登录态
  cities [关键词] [--live] [--json]        查看/搜索 374 个支持的 BOSS 城市及 9 位城市码
  positions [关键词] [--json]              查看/搜索 848 个 BOSS 平台职位类目编码
  filters [--json]                         查看支持的筛选参数码表（规模/融资/薪资/经验/学历/类型）
  summary [选项]                           生成本地岗位市场摘要 + 可复制求职优化提示词
    --input <file>                         从外部 JSON/CSV（兼容 boss-zhipin-scraper）分析，不读数据库
    --details <file>                       配合 --input 加载外部详情 JSON/CSV
    --db <file>                            指定 SQLite 数据库路径（默认当前数据目录 public.db）
    --dataset <jobLibrary|favoriteJobs>    数据库表（默认 jobLibrary）
    --company <a,b>                        本地公司名子串过滤（支持 , / ， / 、，不区分大小写）
    --keyword <词>                         按关键词过滤
    --city <城市>                          按地址包含的城市过滤
    --run-id <N>                           只统计某次任务采集的岗位
    --only-new                             配合 --run-id 只看本轮首次入库岗位
    --diff-base [M]                        配合 --run-id 只看较同范围基准新增（显式指定无效基准直接报错）
    --top <N>                              每维度展示前 N 项（默认 10）
    --summary-only | --prompt-only         只输出摘要 或 只输出提示词
    --out <file>                           将结果原子写入文件
    --json                                 以 JSON 输出
  diff --run-id <N> [--diff-base <M>]      查看同范围跨任务观察差集与可用历史基准（严格校验显式基准）
  import <file> [选项]                     预览并导入 boss-zhipin-scraper 或本软件导出的 JSON/CSV
    --format <auto|boss-zhipin-scraper|native>
    --company <a,b>                        导入前按公司名本地过滤
    --dry-run                              仅预览映射与告警，不写入数据库
  export <file> [选项]                     导出数据库岗位（支持本软件格式与 boss-zhipin-scraper 兼容格式）
    --format <json|csv|scraper-json|scraper-csv>
    --dataset / --company / --keyword / --city / --run-id / --only-new / --diff-base
  collect [选项]                           以“只收集”安全模式启动 GeekGeekRun 采集（不打招呼、不标记）
    --keyword <词> [--city 上海] [--position 100109] [--company "字节跳动,阿里巴巴"]
    --salary / --experience / --degree / --scale / --stage
    --all                                  收集来源全部岗位（默认仅收集符合条件岗位）
    --max-requests / --max-details / --max-minutes
    --dry-run                              校验参数并输出冻结配置与同范围签名，不启动浏览器
`)
}

function flattenPositions() {
  const items = []
  for (const group of positionOptions) {
    for (const sub of group.children || []) {
      for (const leaf of sub.children || []) {
        items.push({
          code: String(leaf.value),
          name: leaf.label,
          group: group.label,
          subgroup: sub.label,
          path: `${group.label} / ${sub.label} / ${leaf.label}`
        })
      }
    }
  }
  return items
}

function resolveElectronBinary() {
  try {
    const req = createRequire(path.join(repoRoot, 'packages/ui/package.json'))
    const electronPath = req('electron')
    if (typeof electronPath === 'string' && fs.existsSync(electronPath)) return electronPath
  } catch {
    // Electron is optional in pure Node setups.
  }
  return null
}

async function openSqlitePlugin(dbPath) {
  const distEntry = path.join(repoRoot, 'packages/sqlite-plugin/dist/index.js')
  const req = createRequire(path.join(repoRoot, 'packages/sqlite-plugin/package.json'))
  const sqlitePlugin = fs.existsSync(distEntry)
    ? req(distEntry)
    : createRequire(path.join(repoRoot, 'packages/ui/package.json'))('@geekgeekrun/sqlite-plugin')
  const ds = await sqlitePlugin.initDb(dbPath, { logging: false })
  return {
    ds,
    db: ds.driver.databaseConnection,
    ensureJobDiscovery: sqlitePlugin.ensureJobDiscovery,
    getJobRunComparison: sqlitePlugin.getJobRunComparison,
    listComparableBaselineRuns: sqlitePlugin.listComparableBaselineRuns
  }
}

function isNativeAbiError(error) {
  const msg = String(error?.message || error || '')
  return error?.code === 'ERR_DLOPEN_FAILED' || /NODE_MODULE_VERSION|better_sqlite3\.node/i.test(msg)
}

async function withDatabase(dbPath, fn, deps) {
  if (deps?.openDb) return deps.openDb(dbPath, fn)
  const ctx = await openSqlitePlugin(dbPath)
  try {
    return await fn(ctx)
  } finally {
    await ctx.ds.destroy()
  }
}

async function runCheckCommand(args, deps) {
  const fetchImpl = deps?.fetchImpl ?? globalThis.fetch
  const dbPath = args.db ? path.resolve(args.db) : (await loadRuntimeUtils()).getPublicDbFilePath()
  const browserFromEnv = process.env.PUPPETEER_EXECUTABLE_PATH && fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)
    ? { browser: 'Configured Browser', executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
    : null
  const browser = deps?.detectBrowser ? deps.detectBrowser() : (browserFromEnv || findFallbackChromiumExecutable())
  const cookies = deps?.readCookies ? deps.readCookies() : await (async () => {
    try { return (await loadRuntimeUtils()).readStorageFile('boss-cookies.json') } catch { return [] }
  })()
  const cookieHeader = cookieHeaderFor(cookies)
  let login = { status: 'missing', detail: '未找到本地 BOSS 登录凭证' }
  if (Array.isArray(cookies) && cookies.length) {
    if (!cookieHeader) {
      login = { status: 'invalid', detail: '已保存的登录凭证均已过期' }
    } else if (args.offline) {
      login = { status: 'unverified', detail: '已检测到本地 Cookie（--offline 跳过在线探测）' }
    } else {
      try {
        const res = await fetchImpl(BOSS_USER_INFO_URL, {
          headers: {
            Cookie: cookieHeader,
            Accept: 'application/json, text/plain, */*',
            Referer: 'https://www.zhipin.com/web/geek/job',
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(10000)
        })
        login = interpretUserInfoResponse(res.status, await res.text())
      } catch (err) {
        login = { status: 'unknown', detail: `无法连接 BOSS 接口：${err?.message || err}` }
      }
    }
  }

  const report = {
    nodeVersion: process.version,
    browser,
    database: { path: dbPath, exists: fs.existsSync(dbPath) },
    login,
    ready: Boolean(browser) && ['valid', 'unverified'].includes(login.status)
  }
  if (args.json) {
    deps.stdout(JSON.stringify(report, null, 2))
  } else {
    deps.stdout('=== GeekGeekRun 环境诊断 ===')
    deps.stdout(`[1/3] Node 运行时: ${report.nodeVersion}`)
    deps.stdout(`[2/3] 浏览器可执行文件: ${browser ? `✅ ${browser.browser} (${browser.executablePath})` : '❌ 未检测到 Chrome / Chromium / Microsoft Edge'}`)
    deps.stdout(`[3/3] 本地数据库: ${report.database.exists ? '✅ 已存在' : 'ℹ️ 尚未初始化'} (${dbPath})`)
    const icon = login.status === 'valid' ? '✅' : login.status === 'unverified' ? 'ℹ️' : login.status === 'restricted' ? '⚠️' : '❌'
    deps.stdout(`[登录] BOSS 状态: ${icon} ${login.status}${login.detail ? ` — ${login.detail}` : ''}`)
  }
  return report.ready ? 0 : 1
}

export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const stdout = deps.stdout ?? (line => console.log(line))
  const stderr = deps.stderr ?? (line => console.error(line))
  const out = { ...deps, stdout, stderr }

  const args = minimist(argv, {
    boolean: [
      'help', 'h', 'version', 'v', 'json', 'live', 'offline', 'dry-run',
      'summary-only', 'prompt-only', 'only-new', 'all', 'check'
    ],
    string: [
      'input', 'details', 'db', 'dataset', 'company', 'keyword', 'city',
      'position', 'salary', 'experience', 'degree', 'scale', 'stage',
      'format', 'out', 'output'
    ]
  })

  let command = args._[0]
  const rest = args._.slice(1)
  if (args.version || args.v) {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages/ui/package.json'), 'utf8'))
    stdout(`geekgeekrun ${pkg.version}`)
    return 0
  }
  if (args.check && !command) command = 'check'
  else if (args['list-cities'] !== undefined && !command) {
    command = 'cities'
    if (typeof args['list-cities'] === 'string' && args['list-cities']) rest.unshift(args['list-cities'])
  } else if (args['list-positions'] !== undefined && !command) {
    command = 'positions'
    if (typeof args['list-positions'] === 'string' && args['list-positions']) rest.unshift(args['list-positions'])
  } else if (args.summary && !command) {
    command = 'summary'
  }

  if (!command || command === 'help' || args.help || args.h) {
    printHelp(stdout)
    return 0
  }

  try {
    if (command === 'check') {
      return await runCheckCommand(args, out)
    }

    if (command === 'cities') {
      const keyword = rest[0] || args.keyword || ''
      let maps
      if (args.live) {
        try {
          maps = await loadLiveCityMaps({ fetchImpl: deps.fetchImpl ?? globalThis.fetch })
        } catch (err) {
          stderr(`⚠️ 在线城市同步失败，已回退本地静态码表：${err?.message || err}`)
        }
      }
      const items = listCities(keyword, maps)
      if (args.json) {
        stdout(JSON.stringify({ total: items.length, cities: items }, null, 2))
      } else if (!items.length) {
        stdout(`没有匹配「${keyword}」的城市`)
      } else {
        stdout(`共 ${items.length} 个城市（支持中文城市名或 9 位城市码）：`)
        for (const item of items) stdout(`  ${item.name}\t${item.code}`)
      }
      return 0
    }

    if (command === 'positions') {
      const needle = String(rest[0] || args.keyword || '').trim().toLowerCase()
      const all = flattenPositions()
      const items = needle
        ? all.filter(it => it.path.toLowerCase().includes(needle) || it.code.includes(needle))
        : all
      if (args.json) {
        stdout(JSON.stringify({ total: items.length, positions: items }, null, 2))
      } else if (!items.length) {
        stdout(`没有匹配「${needle}」的职位类目`)
      } else {
        stdout(`共 ${items.length} 个平台职位类目：`)
        for (const item of items) stdout(`  ${item.code}\t${item.path}`)
      }
      return 0
    }

    if (command === 'filters') {
      if (args.json) {
        stdout(JSON.stringify(FILTER_CODE_CATALOG, null, 2))
      } else {
        for (const [kind, table] of Object.entries(FILTER_CODE_CATALOG)) {
          stdout(`[${kind}] ${Object.entries(table).map(([k, v]) => `${k}=${v}`).join(' | ')}`)
        }
      }
      return 0
    }

    if (command === 'summary') {
      const top = Math.max(1, Number(args.top) || 10)
      const companyArg = normalizeCompanyArg(args.company)
      let summary
      let context = {
        keyword: args.keyword || '',
        city: args.city || '',
        companyFilter: companyArg,
        top
      }
      if (args.input) {
        const loaded = loadJobFileRecords(args.input, {
          format: args.format || 'auto',
          companyFilter: companyArg
        })
        let rows = loaded.rows
        if (args.details) {
          // Detail files often omit company name; join onto already-filtered list rows by encryptJobId.
          const detailLoaded = loadJobFileRecords(args.details, {
            format: args.format || 'auto'
          })
          rows = mergeListAndDetailRows(rows, detailLoaded.rows)
        }
        if (args.city) {
          const cityNeedle = String(args.city).trim().toLowerCase()
          rows = rows.filter(r => String(r.address || '').toLowerCase().includes(cityNeedle))
        }
        summary = summarizeJobs(rows, rows.length, rows.length)
        context = {
          keyword: args.keyword || loaded.metadata.keyword || '',
          city: args.city || loaded.metadata.city || '',
          companyFilter: companyArg || loaded.metadata.companyFilter || '',
          top
        }
      } else {
        const dbPath = args.db ? path.resolve(args.db) : (await loadRuntimeUtils()).getPublicDbFilePath()
        if (!fs.existsSync(dbPath) && !deps.openDb) {
          stderr(`未找到本地数据库：${dbPath}（可先运行采集、导入数据或使用 --input 指定 JSON/CSV）`)
          return 1
        }
        const diffBaseArg = args['diff-base'] !== undefined ? args['diff-base'] : null
        const queried = await withDatabase(dbPath, ({ db, getJobRunComparison }) =>
          queryDbJobs(db, {
            dataset: args.dataset || 'jobLibrary',
            keyword: args.keyword || '',
            city: args.city || '',
            company: companyArg,
            runId: args['run-id'] != null ? Number(args['run-id']) : null,
            onlyNew: Boolean(args['only-new']),
            diffBase: diffBaseArg,
            limit: 5000,
            getJobRunComparison
          }), out)
        summary = summarizeJobs(queried.rows, queried.total, 5000)
      }

      const md = formatJobSummaryMarkdown(summary, context)
      const prompt = buildJobOptimizationPrompt(summary, context)
      let outputText
      if (args.json) {
        outputText = JSON.stringify({ context, summary, markdown: md, prompt }, null, 2)
      } else if (args['prompt-only']) {
        outputText = prompt
      } else if (args['summary-only']) {
        outputText = md
      } else {
        outputText = `${md}\n\n---\n\n## 求职材料优化提示词\n\n${prompt}`
      }
      const outPath = args.out || args.output
      if (outPath) {
        const resolved = path.resolve(outPath)
        fs.mkdirSync(path.dirname(resolved), { recursive: true })
        writeFileAtomicSync(resolved, outputText)
        stdout(`已写入摘要报告：${resolved}`)
      } else {
        stdout(outputText)
      }
      return 0
    }

    if (command === 'diff') {
      const runId = args['run-id'] ?? rest[0]
      if (!runId) throw new Error('请指定 --run-id <任务编号>')
      const explicitBase = args['diff-base']
      if (explicitBase === true || explicitBase === '') {
        throw new Error('--diff-base 必须指定有效的历史任务编号')
      }
      const dbPath = args.db ? path.resolve(args.db) : (await loadRuntimeUtils()).getPublicDbFilePath()
      const result = await withDatabase(dbPath, ({ db, getJobRunComparison, listComparableBaselineRuns }) => {
        const comparison = getJobRunComparison(db, runId, explicitBase !== undefined ? explicitBase : undefined)
        const baselines = listComparableBaselineRuns(db, runId, 20)
        return { comparison, baselines }
      }, out)
      if (args.json) {
        stdout(JSON.stringify(result, null, 2))
      } else {
        const c = result.comparison
        stdout(`=== 任务 #${c.runRecordId} 同范围对比 ===`)
        if (c.baselineRunId) {
          stdout(`基准任务: #${c.baselineRunId}（基准观察 ${c.baselineObserved} 条）`)
          stdout(`本轮观察: ${c.currentObserved} 条 | 新增: ${c.added} | 重复: ${c.retained} | 基准中未观察到: ${c.notObserved}`)
        } else {
          stdout(`暂无可比基准：${c.reason || '原因未知'}`)
        }
        if (result.baselines.length) {
          stdout(`可用历史基准: ${result.baselines.map(b => `#${b.runRecordId}(${b.observedCount}条)`).join('、')}`)
        }
      }
      return 0
    }

    if (command === 'import') {
      const file = rest[0] || args.input
      if (!file) throw new Error('请指定待导入的 JSON 或 CSV 文件路径')
      const companyArg = normalizeCompanyArg(args.company)
      const loaded = loadJobFileRecords(file, {
        format: args.format || 'auto',
        companyFilter: companyArg
      })
      if (args['dry-run']) {
        const preview = {
          fileName: loaded.fileName,
          format: loaded.format,
          totalRows: loaded.rows.length,
          validIdRows: loaded.rows.filter(r => r.encryptJobId).length,
          warnings: loaded.warnings,
          ignoredHeaders: loaded.ignoredHeaders,
          sample: loaded.rows.slice(0, 3)
        }
        if (args.json) {
          stdout(JSON.stringify(preview, null, 2))
        } else {
          stdout(`预览导入: ${preview.fileName}（格式: ${preview.format}，共 ${preview.totalRows} 行，有效职位 ID ${preview.validIdRows} 行）`)
          for (const w of preview.warnings) stdout(`  ⚠️ ${w}`)
          if (preview.ignoredHeaders.length) stdout(`  忽略字段: ${preview.ignoredHeaders.join('、')}`)
        }
        return 0
      }
      const dbPath = args.db ? path.resolve(args.db) : (await loadRuntimeUtils()).getPublicDbFilePath()
      const imported = await withDatabase(dbPath, ({ db, ensureJobDiscovery }) =>
        importJobsIntoDb(db, loaded.rows, {
          sourceFormat: loaded.format,
          sourceFileName: loaded.fileName,
          ensureJobDiscovery
        }), out)
      if (args.json) {
        stdout(JSON.stringify({ fileName: loaded.fileName, format: loaded.format, warnings: loaded.warnings, ...imported }, null, 2))
      } else {
        stdout(`导入完成 (${loaded.format}): 共 ${imported.total} 行，新增 ${imported.inserted}，更新 ${imported.updated}，跳过 ${imported.skipped}`)
        for (const w of loaded.warnings) stdout(`  提示: ${w}`)
        if (imported.errors.length) {
          stderr(`  部分行未导入 (${imported.errors.length} 条错误)，首条：第 ${imported.errors[0].row} 行 ${imported.errors[0].message}`)
        }
      }
      return 0
    }

    if (command === 'export') {
      const outFile = rest[0] || args.out || args.output
      if (!outFile) throw new Error('请指定导出目标文件路径')
      const companyArg = normalizeCompanyArg(args.company)
      const dbPath = args.db ? path.resolve(args.db) : (await loadRuntimeUtils()).getPublicDbFilePath()
      const diffBaseArg = args['diff-base'] !== undefined ? args['diff-base'] : null
      const queried = await withDatabase(dbPath, ({ db, getJobRunComparison }) =>
        queryDbJobs(db, {
          dataset: args.dataset || 'jobLibrary',
          keyword: args.keyword || '',
          city: args.city || '',
          company: companyArg,
          runId: args['run-id'] != null ? Number(args['run-id']) : null,
          onlyNew: Boolean(args['only-new']),
          diffBase: diffBaseArg,
          limit: 200000,
          getJobRunComparison
        }), out)
      const fmt = args.format || (/\.csv$/i.test(outFile) ? 'csv' : 'json')
      const written = writeExportFile(outFile, queried.rows, {
        format: fmt,
        dataset: args.dataset || 'jobLibrary',
        keyword: args.keyword || '',
        city: args.city || '',
        companyFilter: companyArg
      })
      if (args.json) {
        stdout(JSON.stringify(written, null, 2))
      } else {
        stdout(`已导出 ${written.count} 条记录 (${written.format}) → ${written.filePath}`)
      }
      return 0
    }

    if (command === 'collect') {
      const baseConfig = deps.readBaseConfig ? deps.readBaseConfig() : await (async () => {
        const { readConfigFile } = await loadRuntimeUtils()
        return {
          'boss.json': (() => { try { return readConfigFile('boss.json') } catch { return {} } })(),
          'common-job-condition-config.json': (() => { try { return readConfigFile('common-job-condition-config.json') } catch { return {} } })()
        }
      })()
      const plan = buildCollectConfigFromCli(args, baseConfig)
      if (args['dry-run']) {
        if (args.json) {
          stdout(JSON.stringify({ ...plan.summary, scopeSignature: plan.scopeSignature }, null, 2))
        } else {
          stdout('=== GeekGeekRun 只收集计划（Dry Run） ===')
          stdout(`模式: collect（${plan.summary.collectOnlyMatchingJobs ? '仅符合条件' : '收集全部'}，严禁打招呼或标记不合适）`)
          stdout(`关键词: ${plan.summary.keyword || '(无)'} | 平台职类: ${plan.summary.positionCodes.join(',') || '(无)'}`)
          stdout(`城市: ${plan.summary.city ? `${plan.summary.city.name} (${plan.summary.city.code})` : '不限'}`)
          if (plan.summary.companies.length) stdout(`公司过滤: ${plan.summary.companies.join('、')}`)
          stdout(`预算: 请求 ${plan.summary.budget.requests} / 详情 ${plan.summary.budget.detailRequests} / 时长 ${plan.summary.budget.activeMinutes} 分钟`)
          stdout(`同范围签名: ${plan.scopeSignature}`)
        }
        return 0
      }

      const { getPublicDbFilePath, runtimeFolderPath, storageFilePath } = await loadRuntimeUtils()
      const { writeTaskConfigSnapshot } = await import('./task-config-snapshot.mjs')
      const { createBudgetStore } = await import('./run-budget-store.mjs')
      const dbPath = args.db ? path.resolve(args.db) : getPublicDbFilePath()
      const runRecordId = await withDatabase(dbPath, ({ db }) => {
        const res = db.prepare('INSERT INTO auto_start_chat_run_record (date, configSnapshot) VALUES (?, ?)')
          .run(new Date().toISOString().replace('T', ' ').replace('Z', ''), JSON.stringify({
            version: 2, task: 'auto', savedAt: new Date().toISOString(), actualConfig: plan.config
          }))
        return Number(res.lastInsertRowid)
      }, out)

      const snapshotPath = writeTaskConfigSnapshot(
        path.join(runtimeFolderPath, 'task-configs'),
        runRecordId,
        plan.config
      )
      createBudgetStore(storageFilePath, runRecordId).save({
        usage: { requests: 0, detailRequests: 0, activeMs: 0 },
        baselineUnknown: false
      })
      const workerEntry = path.join(repoRoot, 'packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs')
      const spawnFn = deps.spawnWorker ?? ((cmd, spawnArgs, opts) => spawnSync(cmd, spawnArgs, opts))
      const child = spawnFn(process.execPath, [workerEntry, `--run-record-id=${runRecordId}`], {
        stdio: 'inherit',
        env: { ...process.env, GEEKGEEKRUN_TASK_CONFIG_FILE: snapshotPath }
      })
      if (child.error) throw child.error
      return child.status ?? 0
    }

    throw new Error(`未知命令: ${command}（运行 --help 查看所有命令）`)
  } catch (error) {
    if (!deps.openDb && isNativeAbiError(error) && process.env.GEEKGEEKRUN_CLI_REEXEC !== '1') {
      const electronBin = resolveElectronBinary()
      if (electronBin) {
        const rerun = spawnSync(electronBin, [fileURLToPath(import.meta.url), ...argv], {
          stdio: 'inherit',
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', GEEKGEEKRUN_CLI_REEXEC: '1' }
        })
        if (rerun.error) {
          stderr(`❌ 切换原生 SQLite 运行时失败：${rerun.error.message}`)
          return 1
        }
        return rerun.status ?? 0
      }
    }
    stderr(`❌ ${error?.message || error}`)
    return 1
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(process.argv.slice(2)).then(code => {
    process.exitCode = code
  })
}
