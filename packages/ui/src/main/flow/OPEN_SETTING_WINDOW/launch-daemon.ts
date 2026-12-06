import { spawn } from 'child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { connectToDaemon } from './connect-to-daemon'
import { getReLaunchEntryArgs } from '../../utils/relaunch-args'
import { readDaemonEndpoint } from '../../features/daemon-endpoint'
import {
  DAEMON_APP_VERSION_ENV_KEY,
  UI_ENTRY_ARGS_ENV_KEY
} from '@geekgeekrun/protocol/spawn-contract.mjs'

/**
 * 轮询 /healthz 直到守护进程就绪，或超时。
 *
 * 替代旧 fd 3 上 `DAEMON_READY` 的做法：P8 删除旧 JSONL 协议后，daemon 的
 * 就绪判定与「已在运行」的判定统一到 /healthz——daemon 单例仲裁也用同一个。
 *
 * 总时限 30s，指数退避从 100ms 起。10s 对冷启动不够：Windows 上 Electron +
 * NestJS + SQLite 首次初始化，实测会出现 11-12s 才写锁的情况；UI 先超时、
 * daemon 随后才就绪，接着因无会话空转退出。留出 30s，失败时仍会清锁重试。
 */
async function waitForDaemonReady(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let delay = 100
  while (Date.now() < deadline) {
    const endpoint = readDaemonEndpoint()
    if (endpoint) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 800)
        try {
          const res = await fetch(`${endpoint.endpoint}/healthz`, {
            signal: controller.signal
          })
          if (res.ok) {
            return
          }
        } finally {
          clearTimeout(timer)
        }
      } catch {
        // 锁文件存在但 daemon 还没起来（刚写完锁），继续等
      }
    }
    await new Promise((r) => setTimeout(r, delay))
    delay = Math.min(delay * 2, 1_000)
  }
  throw new Error('等待守护进程就绪超时')
}

/** 守护进程锁文件路径（与 daemon 侧 getLockFilePath 同一约定） */
function getLockFilePath(): string {
  return path.join(getRuntimeFolderPath(), 'run', 'daemon.lock')
}

/**
 * 守护进程入口脚本。
 *
 * 守护进程以 `ELECTRON_RUN_AS_NODE` 启动时，可执行文件之后必须给出要运行的脚本。
 * 开发模式下 `app.getAppPath()` 是 `packages/ui`，`node_modules` 里是 pnpm 软链；
 * 打包模式下是 `resources/app.asar`，入口在包内同名位置。两种布局落在同一个相对
 * 路径，因此不用 `require.resolve`——那还需要处理 CJS 产物与 ESM 源码之间的差异。
 */
export function resolveDaemonEntryScript(): string {
  return path.join(
    app.getAppPath(),
    'node_modules',
    '@geekgeekrun',
    'daemon',
    'dist',
    'index.js'
  )
}

/** 本地回环探活；超过这个时间还没回应，就按「不在了」处理 */
const HEALTH_PROBE_TIMEOUT_MS = 800
/** 探活结果缓存：任务列表每 2s 轮询一次，没必要每次都打一遍 /healthz */
const HEALTH_CACHE_MS = 1_000
/** 两次拉起之间的最小间隔：守护进程起不来时不要每个查询都去 spawn 一次 */
const MIN_RELAUNCH_INTERVAL_MS = 5_000

let ensureInFlight: Promise<void> | null = null
let lastRelaunchAt = 0
let lastHealthyAt = 0

export async function isDaemonHealthy(
  timeoutMs = HEALTH_PROBE_TIMEOUT_MS
): Promise<boolean> {
  const endpoint = readDaemonEndpoint()
  if (!endpoint) return false
  try {
    const res = await fetch(`${endpoint.endpoint}/healthz`, {
      signal: AbortSignal.timeout(timeoutMs)
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * 确保守护进程在服务、且事件通道已连上。
 *
 * UI 只在启动时拉起一次守护进程；它被强杀 / 崩溃后锁文件会留在原地、指向旧端口，
 * 渲染层每个查询拿到的都是这把陈旧锁（ERR_CONNECTION_REFUSED）。所以数据查询与
 * 任务启动前都先经过这里：探活失败就按启动流程重新拉起并重建 WebSocket。
 *
 * 并发调用共享同一次探活 / 拉起；拉起失败后按最小间隔节流，避免狂刷 spawn。
 */
export async function ensureDaemonReady(): Promise<void> {
  if (ensureInFlight) return ensureInFlight
  ensureInFlight = (async () => {
    if (Date.now() - lastHealthyAt >= HEALTH_CACHE_MS) {
      if (await isDaemonHealthy()) {
        lastHealthyAt = Date.now()
      } else {
        lastHealthyAt = 0
        if (Date.now() - lastRelaunchAt < MIN_RELAUNCH_INTERVAL_MS) {
          throw new Error('守护进程不可用，刚刚尝试过拉起，请稍后重试')
        }
        lastRelaunchAt = Date.now()
        await launchDaemon()
        lastHealthyAt = Date.now()
        return
      }
    }
    // 已经连上时 connectToDaemon 会直接返回；断过则在这里重建并拿到新 sessionId
    await connectToDaemon()
  })().finally(() => {
    ensureInFlight = null
  })
  return ensureInFlight
}

export async function launchDaemon() {
  let daemonProcess: ReturnType<typeof spawn> | null = null
  async function startDaemon() {
    console.log('启动守护进程...')
    daemonProcess = spawn(
      process.argv[0],
      [resolveDaemonEntryScript()],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
        env: {
          ...process.env,
          // 只有守护进程用 Node 模式：它不创建窗口、不依赖任何 Electron API，
          // 启动路径因此不含图形子系统初始化；原故障现场的 11–12s 冷启动不会再被
          // Chromium 启动放大（devbox 热缓存下新旧路径都 <1s）。
          // 守护进程会在启动后立刻把这个变量从自身环境删除，避免界面子进程与
          // worker 继承后一起退化成 Node。
          ELECTRON_RUN_AS_NODE: '1',
          // 守护进程进程里没有 electron.app，版本号由界面注入；缺省才回退包版本。
          [DAEMON_APP_VERSION_ENV_KEY]: app.getVersion(),
          // 守护进程派生 UI 子进程时要用同一套入口参数，但它不能 import electron
          // 的 `app`（纯 Node 环境会崩），所以这里算好传过去。
          // **打包模式也要写**（值为 `[]`）——让守护进程能把「打包模式本就不需要
          // 入口路径」与「没人按约定装配」区分开，后者必须报错而不是静默派生出一个
          // 没有 app 的 Electron（那会弹出 Electron 自带的欢迎页）。
          [UI_ENTRY_ARGS_ENV_KEY]: JSON.stringify(getReLaunchEntryArgs())
        }
      }
    )

    daemonProcess.stdout?.on('data', (data) => {
      console.log(`守护进程输出: ${data}`)
    })

    daemonProcess.stderr?.on('data', (data) => {
      console.error(`守护进程错误: ${data}`)
    })

    // P8：不再等 fd3 的 DAEMON_READY，改等 /healthz 轮询
    await waitForDaemonReady()
  }
  try {
    await connectToDaemon()
    return
  } catch (err) {
    console.log('连接守护进程失败，尝试拉起', err)
  }

  // 重试一次。
  //
  // 原实现在第二次尝试前调 `ensureIpcPipeName({ isReset: true })`，日志写的是
  // 「try to change port」——但那是命名管道时代的遗物：P8 之后端口由守护进程自己
  // bind 决定，管道名没有任何读取方（`GEEKGEEKRUND_PIPE_NAME` 全仓只剩写入）。
  // 于是重置它什么也没改变，第二次尝试与第一次**输入完全相同**，必然同样失败。
  //
  // 真正值得重试的是「陈旧锁」这一种：上一个实例被强杀、锁文件留在原地，
  // 新实例要先清掉它才起得来。所以这里改成清锁后重试。
  try {
    await startDaemon()
  } catch (firstErr) {
    console.log('拉起守护进程失败，清理可能的陈旧锁后重试', firstErr)
    daemonProcess?.kill('SIGKILL')
    try {
      fs.rmSync(getLockFilePath(), { force: true })
    } catch {
      // 锁文件本来就不在，继续
    }
    await startDaemon()
  }
  await connectToDaemon()
}
