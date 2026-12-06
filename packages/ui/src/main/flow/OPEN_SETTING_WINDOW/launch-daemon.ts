import { spawn, type ChildProcess } from 'child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import {
  isProcessAlive,
  readProcessStartTime
} from '@geekgeekrun/utils/process-identity.mjs'
import { connectToDaemon } from './connect-to-daemon'
import { getReLaunchEntryArgs } from '../../utils/relaunch-args'
import { readDaemonEndpoint } from '../../features/daemon-endpoint'
import {
  DAEMON_APP_VERSION_ENV_KEY,
  UI_ENTRY_ARGS_ENV_KEY
} from '@geekgeekrun/protocol/spawn-contract.mjs'
import type {
  DaemonLaunchFailure,
  DaemonLaunchFailureReason,
  DaemonLaunchResult
} from '../../../common/startup-contract'

/**
 * 监听 /healthz 直到守护进程就绪，或超时。
 */
const READY_TIMEOUT_MS = 30_000
/** 本地回环探活；超过这个时间还没回应，就按「不在了」处理 */
const HEALTH_PROBE_TIMEOUT_MS = 800
/** 探活结果缓存：任务列表每 2s 轮询一次，没必要每次都打一遍 /healthz */
const HEALTH_CACHE_MS = 1_000
/** 两次拉起之间的最小间隔：守护进程起不来时不要每个查询都去 spawn 一次 */
const MIN_RELAUNCH_INTERVAL_MS = 5_000
/** 锁里的进程启动时刻与本进程认定的时间容差（与 daemon 侧单例仲裁一致） */
const PID_START_TOLERANCE_MS = 5_000
/** 终止进程时的两级等待 */
const TERMINATE_GRACE_MS = 3_000
const FORCE_KILL_WAIT_MS = 5_000
/** 失败详情里保留的 stderr 尾部长度 */
const STDERR_TAIL_LIMIT = 8 * 1024

/** 仅用于 E2E：强制制造启动失败（`once` = 第一次失败、重试成功） */
const TEST_LAUNCH_FAILURE_ENV = 'GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE'

export class DaemonLaunchError extends Error {
  readonly reason: DaemonLaunchFailureReason
  readonly detail?: string
  readonly canForce?: boolean

  constructor(
    reason: DaemonLaunchFailureReason,
    message: string,
    extra: { detail?: string; canForce?: boolean } = {}
  ) {
    super(message)
    this.name = 'DaemonLaunchError'
    this.reason = reason
    this.detail = extra.detail
    this.canForce = extra.canForce
  }
}

function failure(
  reason: DaemonLaunchFailureReason,
  message: string,
  extra: { detail?: string; canForce?: boolean } = {}
): DaemonLaunchFailure {
  return { ok: false, reason, message, detail: extra.detail, canForce: extra.canForce }
}

function toFailure(err: unknown): DaemonLaunchFailure {
  if (err instanceof DaemonLaunchError) {
    return failure(err.reason, err.message, { detail: err.detail, canForce: err.canForce })
  }
  return failure('spawn-error', err instanceof Error ? err.message : String(err))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForDaemonReady(timeoutMs = READY_TIMEOUT_MS): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let delay = 100
  while (Date.now() < deadline) {
    const endpoint = readDaemonEndpoint()
    if (endpoint) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), HEALTH_PROBE_TIMEOUT_MS)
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
    await sleep(delay)
    delay = Math.min(delay * 2, 1_000)
  }
  throw new DaemonLaunchError('timeout', '等待守护进程就绪超时')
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

interface LockSnapshot {
  pid?: number
  port?: number
  token?: string
  startedAt?: number
}

function readLockSnapshot(): LockSnapshot | null {
  try {
    return JSON.parse(fs.readFileSync(getLockFilePath(), 'utf-8')) as LockSnapshot
  } catch {
    return null
  }
}

/**
 * 只在锁仍然指向指定 pid 时删除。
 *
 * 重试/清理时绝不能无条件 `rmSync`：锁可能属于另一个仍存活的实例，删掉它会造出
 * 第二个 daemon，旧实例退出时还会把新锁删掉。
 */
function removeLockIfStillPointingAt(pid: number | null): void {
  const lock = readLockSnapshot()
  if (!lock) return
  if (pid !== null && lock.pid !== pid) return
  try {
    fs.rmSync(getLockFilePath(), { force: true })
  } catch {
    // 已被别人清理
  }
}

function createStderrTail() {
  let text = ''
  return {
    push(chunk: Buffer): void {
      text = (text + chunk.toString()).slice(-STDERR_TAIL_LIMIT)
    },
    text(): string | undefined {
      const trimmed = text.trim()
      return trimmed || undefined
    }
  }
}

async function waitForPidExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true
    await sleep(100)
  }
  return !isProcessAlive(pid)
}

async function terminateChild(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null) return
  try {
    child.kill('SIGKILL')
  } catch {
    // 可能已经退出
  }
  await waitForPidExit(child.pid, TERMINATE_GRACE_MS)
}

/** 两级终止：先 SIGTERM，等不到再 SIGKILL */
async function terminatePid(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    if (!isProcessAlive(pid)) return true
  }
  if (await waitForPidExit(pid, TERMINATE_GRACE_MS)) return true
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // 可能刚好退出
  }
  return waitForPidExit(pid, FORCE_KILL_WAIT_MS)
}

async function isDaemonHealthy(timeoutMs = HEALTH_PROBE_TIMEOUT_MS): Promise<boolean> {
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

type LockClassification =
  | { kind: 'none' | 'stale' | 'foreign-pid-alive' | 'starting' }
  | { kind: 'unresponsive'; canForce: boolean; pid: number }

function classifyLock(lock: LockSnapshot): LockClassification {
  const pid = typeof lock.pid === 'number' && lock.pid > 0 ? lock.pid : null
  if (!pid) {
    // 没有 pid：可能是另一个实例刚原子创建了空锁、还没写完内容。
    // 不能删，也不能据此判断为无响应——继续走正常拉起，由 daemon 侧仲裁等待。
    return { kind: 'starting' }
  }
  if (!isProcessAlive(pid)) {
    return { kind: 'stale' }
  }
  const startedAt = readProcessStartTime(pid)
  if (startedAt === null) {
    return { kind: 'unresponsive', canForce: false, pid }
  }
  if (startedAt > (lock.startedAt ?? 0) + PID_START_TOLERANCE_MS) {
    // 进程号被复用：它不是当初写锁的那个实例，锁是陈旧的
    return { kind: 'foreign-pid-alive' }
  }
  return { kind: 'unresponsive', canForce: true, pid }
}

function spawnDaemonProcess(): {
  child: ChildProcess
  exitOutcome: Promise<never>
} {
  console.log('启动守护进程...')
  const child = spawn(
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
  lastLaunchChild = child

  const stderrTail = createStderrTail()
  child.stdout?.on('data', (data) => {
    console.log(`守护进程输出: ${data}`)
  })
  child.stderr?.on('data', (data: Buffer) => {
    stderrTail.push(data)
    console.error(`守护进程错误: ${data}`)
  })

  const exitOutcome = new Promise<never>((_, reject) => {
    child.once('error', (err) => {
      reject(new DaemonLaunchError('spawn-error', `派生守护进程失败：${err.message}`))
    })
    child.once('exit', (code, signal) => {
      reject(
        new DaemonLaunchError(
          'spawn-exit',
          `守护进程启动后立即退出（code=${code ?? 'null'}，signal=${signal ?? 'null'}）`,
          { detail: stderrTail.text() }
        )
      )
    })
  })
  exitOutcome.catch(() => {
    // 就绪之后子进程才退出时，这个拒绝没有消费者；吞掉避免未处理拒绝
  })
  return { child, exitOutcome }
}

/** 派生并等待就绪；失败时安全清理本次子进程与它写下的锁，再重试一次 */
async function spawnWithRetry(): Promise<DaemonLaunchResult> {
  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let child: ChildProcess | null = null
    try {
      const spawned = spawnDaemonProcess()
      child = spawned.child
      await Promise.race([waitForDaemonReady(), spawned.exitOutcome])
      await connectToDaemon()
      lastHealthyAt = Date.now()
      return { ok: true }
    } catch (err) {
      lastError = err
      console.warn('拉起守护进程失败', err)
      if (child) {
        await terminateChild(child)
        // 只清理这次子进程自己写下的锁；属于其他存活实例的锁不能动
        removeLockIfStillPointingAt(child.pid ?? null)
      }
    }
  }
  return toFailure(lastError)
}

/**
 * 一次完整的拉起尝试：先复用已就绪实例，再分类锁，最后派生。
 *
 * 分类顺序很重要：锁指向一个「活着但不响应」的实例时，不 spawn——那只会派生一个
 * 注定 giveup 的新进程，并让用户多等一个超时。
 */
async function runLaunchAttempt(): Promise<DaemonLaunchResult> {
  try {
    await connectToDaemon()
    lastHealthyAt = Date.now()
    return { ok: true }
  } catch (err) {
    console.log('连接守护进程失败，尝试拉起', err)
  }

  const lock = readLockSnapshot()
  if (lock) {
    if (await isDaemonHealthy()) {
      try {
        await connectToDaemon()
        lastHealthyAt = Date.now()
        return { ok: true }
      } catch (err) {
        return failure(
          'spawn-error',
          `守护进程已在服务，但会话建立失败：${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    const classification = classifyLock(lock)
    if (classification.kind === 'unresponsive') {
      return failure(
        'unresponsive',
        classification.canForce
          ? '已有守护进程在运行，但没有响应。'
          : '已有进程占用锁文件，但无法核验它的身份，暂时不能自动处理。',
        { canForce: classification.canForce }
      )
    }
    if (classification.kind === 'stale' || classification.kind === 'foreign-pid-alive') {
      removeLockIfStillPointingAt(typeof lock.pid === 'number' ? lock.pid : null)
    }
    // 'starting'：空锁，可能是另一个实例正在启动；不删，交给 daemon 侧仲裁等待
  }

  return spawnWithRetry()
}

// ─── 对外入口 ────────────────────────────────────────────────────────────

let ensureInFlight: Promise<void> | null = null
let startupAttempt: Promise<DaemonLaunchResult> | null = null
let startupResult: DaemonLaunchResult | null = null
let lastLaunchChild: ChildProcess | null = null
let lastRelaunchAt = 0
let lastHealthyAt = 0
let injectedOnceUsed = false

function takeInjectedFailure(): DaemonLaunchFailure | null {
  const mode = process.env[TEST_LAUNCH_FAILURE_ENV]
  if (mode !== 'always' && mode !== 'once') return null
  if (mode === 'once') {
    if (injectedOnceUsed) return null
    injectedOnceUsed = true
  }
  return failure('spawn-error', '守护进程启动失败（测试注入）')
}

function startAttempt(): Promise<DaemonLaunchResult> {
  if (startupAttempt) return startupAttempt
  lastRelaunchAt = Date.now()
  startupAttempt = (async () => {
    const injected = takeInjectedFailure()
    if (injected) {
      lastHealthyAt = 0
      return injected
    }
    const result = await runLaunchAttempt()
    lastHealthyAt = result.ok ? Date.now() : 0
    return result
  })()
    .then((result) => {
      startupResult = result
      return result
    })
    .finally(() => {
      startupAttempt = null
    })
  return startupAttempt
}

/** 启动状态页使用：共享正在进行的尝试，或返回本次启动已经得出的结论 */
export function waitForStartupResult(): Promise<DaemonLaunchResult> {
  if (startupAttempt) return startupAttempt
  if (startupResult) return Promise.resolve(startupResult)
  return startAttempt()
}

/** 由窗口创建后立即调用：在后台开始启动，不阻塞界面 */
export function startDaemonForStartup(): Promise<DaemonLaunchResult> {
  startupResult = null
  return startAttempt()
}

/** 用户点击「重试」：绕过自动重拉节流，重新开始一次尝试 */
export function retryDaemonStartup(): Promise<DaemonLaunchResult> {
  if (startupAttempt) return startupAttempt
  lastRelaunchAt = 0
  lastHealthyAt = 0
  startupResult = null
  return startAttempt()
}

/**
 * 用户点击「强制重启」：仅用于「锁指向的实例存活但不响应」。
 *
 * 必须先核验身份（启动时刻不晚于锁的写入时间）才能终止；核验不了就宁可不杀。
 */
export async function forceRestartDaemon(): Promise<DaemonLaunchResult> {
  if (startupAttempt) return startupAttempt
  lastRelaunchAt = 0
  lastHealthyAt = 0
  startupResult = null

  const lock = readLockSnapshot()
  if (!lock?.pid) {
    return startAttempt()
  }

  if (await isDaemonHealthy()) {
    try {
      await connectToDaemon()
      lastHealthyAt = Date.now()
      return { ok: true }
    } catch {
      // 继续走强制流程
    }
  }

  if (!isProcessAlive(lock.pid)) {
    removeLockIfStillPointingAt(lock.pid)
    return startAttempt()
  }

  const startedAt = readProcessStartTime(lock.pid)
  if (startedAt === null) {
    return failure(
      'unresponsive',
      '无法核验锁文件里进程的身份，暂不能强制终止。请退出应用后手动处理。',
      { canForce: false }
    )
  }
  if (startedAt > (lock.startedAt ?? 0) + PID_START_TOLERANCE_MS) {
    // 进程号被复用：锁是陈旧的，不该杀这个无关进程
    removeLockIfStillPointingAt(lock.pid)
    return startAttempt()
  }

  // 终止前再确认一次锁没有变化（避免杀到刚换上的新实例）
  const fresh = readLockSnapshot()
  if (!fresh || fresh.pid !== lock.pid) {
    return startAttempt()
  }

  const terminated = await terminatePid(lock.pid)
  if (!terminated) {
    return failure('unresponsive', '无响应的守护进程未能退出，暂不启动新实例。', {
      canForce: true
    })
  }

  removeLockIfStillPointingAt(lock.pid)
  return startAttempt()
}

/** 退出应用前调用：只终止本次派生且尚未就绪的子进程；已就绪的交给空转退出 */
export async function terminatePendingLaunch(): Promise<void> {
  const child = lastLaunchChild
  if (!child || child.exitCode !== null) return
  if (await isDaemonHealthy()) return
  await terminateChild(child)
}

/**
 * 确保守护进程在服务、且事件通道已连上。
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
        if (Date.now() - lastRelaunchAt < MIN_RELAUNCH_INTERVAL_MS && !startupAttempt) {
          throw new Error('守护进程不可用，刚刚尝试过拉起，请稍后重试')
        }
        const result = await startDaemonForStartup()
        if (!result.ok) {
          throw new DaemonLaunchError(result.reason, result.message, {
            detail: result.detail,
            canForce: result.canForce
          })
        }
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

/**
 * 非桌面模式（`geekAutoStartWithBoss` 等）使用的拉起入口：失败直接抛出。
 * 桌面模式的启动状态页使用 `waitForStartupResult` / `retryDaemonStartup`。
 */
export async function launchDaemon(): Promise<void> {
  const result = await runLaunchAttempt()
  if (!result.ok) {
    throw new DaemonLaunchError(result.reason, result.message, {
      detail: result.detail,
      canForce: result.canForce
    })
  }
}
