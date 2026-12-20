#!/usr/bin/env node
/**
 * 端到端验证：让真实的自动开聊脚本跑在 mock 页面上。
 *
 * 启动一个独立运行时目录（不碰真实数据库），设置
 * `GEEKGEEKRUN_MOCK_BOSS_URL`，然后调用 `mainLoop`。
 * 只跑到「第一次 mock 投递成功」为止——在 `newChatStartup` 钩子里
 * 记录 payload 后主动中止，不写库、不进入下一轮。
 *
 * 依赖 mock dev server 已在 5180 端口运行。
 * 用法：
 *   node scripts/verify-automation-entry.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const repoRoot = path.resolve(packageRoot, '..', '..')
const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'))

const MOCK_URL = process.env.MOCK_SITE_URL || 'http://127.0.0.1:5180'
const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mock-entry-'))

process.env.GEEKGEEKRUN_HOME = runtimeDir
process.env.GEEKGEEKRUN_MOCK_BOSS_URL = MOCK_URL

// 始终写一份确定性的配置：mock 数据的活跃度可能为 null（库里没有记录），
// 关掉活跃度筛选，避免验证脚本被「未知活跃度按最不活跃处理」拦住。
const defaultBossConfig = JSON.parse(
  fs.readFileSync(
    path.join(
      repoRoot,
      'packages/geek-auto-start-chat-with-boss/default-config-file/boss.json'
    ),
    'utf8'
  )
)
const bossConfig = {
  ...defaultBossConfig,
  jobFilterMatchType: 'regex',
  isSageTimeEnabled: false,
  markAsNotActiveSelectedTimeRange: 0
}
// MOCK_VERIFY_FILTERS=1 时再写一份带筛选条件的配置，覆盖下拉/城市弹窗路径
if (process.env.MOCK_VERIFY_FILTERS === '1') {
  Object.assign(bossConfig, {
    // STATIC_COMBINE：单条条件里同时带城市与经验，一次覆盖城市弹窗和下拉两条路径
    combineRecommendJobFilterType: 2,
    anyCombineRecommendJobFilter: {
      cityList: [],
      salaryList: [],
      experienceList: [],
      degreeList: [],
      scaleList: [],
      industryList: []
    },
    staticCombineRecommendJobFilterConditions: [{ city: '北京', experience: 104 }],
    isSkipEmptyConditionForCombineRecommendJobFilter: false,
    jobNotMatchStrategy: 1,
    jobNotActiveStrategy: 1,
    expectCityList: [],
    expectCityNotMatchStrategy: 3,
    jobSourceList: [{ type: 'expect', enabled: true }],
    blockCompanyNameRegExpStr: ''
  })
}
fs.mkdirSync(path.join(runtimeDir, 'config'), { recursive: true })
fs.writeFileSync(
  path.join(runtimeDir, 'config', 'boss.json'),
  JSON.stringify(bossConfig, null, 2)
)

function makeHook() {
  return {
    call() {},
    promise: async () => {}
  }
}

let captured = null
let chatContext = null
let userInfo = null
let mainFlowArgs = null

const hooks = {
  userInfoResponse: {
    call() {},
    promise: async (payload) => {
      userInfo = payload?.userInfoResponse ?? null
    }
  },
  mainFlowWillLaunch: {
    call() {},
    promise: async (args) => {
      mainFlowArgs = args
    }
  },
  jobDetailIsGetFromRecommendList: {
    call() {},
    promise: async (payload) => {
      captured = payload
    }
  },
  newChatStartup: {
    call() {},
    promise: async (payload, context) => {
      chatContext = context
      throw new Error('STOP_AFTER_FIRST_MOCK_CHAT')
    }
  }
}
for (const name of [
  'browserInitTestPassed',
  'browserLaunched',
  'pageGotten',
  'pageLoaded',
  'cookieWillSet',
  'newChatWillStartup',
  'jobMarkedAsNotSuit',
  'jobMatchedWithLlm',
  'noPositionFoundForCurrentJob',
  'noPositionFoundAfterTraverseAllJob',
  'errorEncounter',
  'encounterEmptyRecommendJobList',
  'sageTimeEnter',
  'sageTimeExit'
]) {
  hooks[name] = makeHook()
}

let exitCode = 0
let bundleDir = ''
try {
  // 生产脚本是给打包器用的（无扩展名导入、裸 JSON 导入），Node 直跑不了；
  // 用 esbuild 打成一个 ESM 临时包，第三方依赖保持 external，从仓库根解析。
  const esbuild = requireFromRepo('esbuild')
  bundleDir = fs.mkdtempSync(path.join(packageRoot, '.tmp-verify-'))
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
            // laodeng 是 CJS，打进 ESM 包会把 require 变成 esbuild 的 shim；仓库根
            // node_modules 里有它的 workspace 链接，保持 external 即可。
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
    console.error('[verify-entry] mainLoop 在没有触发钩子的情况下返回了，不符合预期')
    exitCode = 1
  } catch (err) {
    if (!(err instanceof Error) || err.message !== 'STOP_AFTER_FIRST_MOCK_CHAT') {
      throw err
    }
  }

  if (!captured) throw new Error('没有拿到职位详情 payload')
  if (!chatContext) throw new Error('没有触发 newChatStartup —— mock 投递没有成功')
  const { jobInfo, bossInfo, brandComInfo } = captured
  if (!jobInfo?.encryptId) throw new Error('payload 缺 jobInfo.encryptId')
  if (!jobInfo?.jobName) throw new Error('payload 缺 jobInfo.jobName')
  if (!jobInfo?.postDescription) throw new Error('payload 缺 jobInfo.postDescription')
  // 活跃度可能取不到（库里没有记录或值为空），脚本会把空值按「未知」处理
  if (!bossInfo || !('activeTimeDesc' in bossInfo)) {
    throw new Error('payload 缺 bossInfo.activeTimeDesc 字段')
  }
  if (!brandComInfo?.brandName) throw new Error('payload 缺 brandComInfo.brandName')
  if (userInfo?.code !== 0) throw new Error(`getUserInfo 响应异常：${JSON.stringify(userInfo)}`)
  if (!mainFlowArgs?.blockJobNotSuit) throw new Error('mainFlowWillLaunch 没有拿到黑名单集合')

  console.log('自动开聊脚本在 mock 页面上完成了首次职位详情读取与 Mock 投递')
  console.log(
    JSON.stringify(
      {
        jobId: jobInfo.encryptId,
        jobName: jobInfo.jobName,
        company: brandComInfo.brandName,
        bossActive: bossInfo.activeTimeDesc,
        userInfoCode: userInfo.code,
        chatStartupFrom: chatContext.chatStartupFrom,
        matchMethod: chatContext.matchMethod,
        aiMatchRecordId: chatContext.aiMatchRecordId ?? null
      },
      null,
      2
    )
  )
} catch (err) {
  console.error('[verify-entry] 失败：', err instanceof Error ? err.stack : err)
  exitCode = 1
} finally {
  try {
    fs.rmSync(runtimeDir, { recursive: true, force: true })
  } catch {
    // ignore
  }
  if (bundleDir) {
    try {
      fs.rmSync(bundleDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}

process.exit(exitCode)
