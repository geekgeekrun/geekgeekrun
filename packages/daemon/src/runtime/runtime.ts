import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * P6: Runner 运行时可插拔。
 *
 * 设计原则（design.md D1-D5）：
 * D1 默认值 = 本程序自带 Electron（任务仍以普通 Electron 进程启动，行为与变更前一致）
 * D2 探测靠跑 --version 自报，不靠文件名猜种类；带超时 + 缓存
 * D3 参数差异由派生方消化，任务代码不含运行时分支
 * D4 原生模块兼容只做如实告知，不做兼容
 * D5 /api/runtimes 返回探测结论，不是配置回显
 */

// ─── 类型 ────────────────────────────────────────────────────────────────

export type RuntimeKind = 'electron' | 'node' | 'bun' | 'deno' | 'custom'

/** 配置文件 schema */
export interface RuntimeConfig {
  kind?: RuntimeKind
  /** custom 或非默认 kind 时的可执行文件路径 */
  path?: string
}

/** 解析后的运行时规格——daemon 用它 spawn */
export interface RuntimeSpec {
  kind: RuntimeKind
  /** 可执行文件绝对路径 */
  execPath: string
  /** 传给 execPath 的参数（不含入口脚本） */
  args: string[]
  /** 需要合并进子进程的环境变量（由运行时差异决定，默认运行时不需要） */
  env?: Record<string, string>
}

/** 探测结论 */
export interface ProbeResult {
  kind: RuntimeKind
  execPath: string
  /** 自报版本串（解析到的第一行有效输出） */
  version: string
  /** 探测是否成功 */
  ok: boolean
  /** ok=false 时的不可用原因 */
  reason?: string
}

// ─── 默认值 ──────────────────────────────────────────────────────────────

/**
 * 默认运行时 = 本程序自带 Electron，行为与变更前逐字节一致。
 *
 * 刻意**不**注入 `ELECTRON_RUN_AS_NODE`：只有守护进程自身使用 Node 模式
 * （由界面拉起时显式设置），任务 worker 仍是普通 Electron 进程。多一个默认 env
 * 等于给派生路径留了一条隐式 Node 入口，容易在后续改动中被误接通。
 */
export function defaultRuntimeSpec(): RuntimeSpec {
  return {
    kind: 'electron',
    execPath: process.argv[0],
    args: []
  }
}

// ─── 配置读写 ────────────────────────────────────────────────────────────

export function getRuntimeConfigFilePath(): string {
  return path.join(getRuntimeFolderPath(), 'config', 'runtime.json')
}

/** 读 runtime.json。文件不存在 / 读不动 / 格式不对 → 返回 null */
export function readRuntimeConfig(filePath = getRuntimeConfigFilePath()): RuntimeConfig | null {
  try {
    if (!fs.existsSync(filePath)) return null
    const raw = fs.readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const { kind, path: execPath } = parsed as { kind?: unknown; path?: unknown }
    const validKinds: RuntimeKind[] = ['electron', 'node', 'bun', 'deno', 'custom']
    const normalized: RuntimeConfig = {}
    if (typeof kind === 'string' && validKinds.includes(kind as RuntimeKind)) {
      normalized.kind = kind as RuntimeKind
    }
    if (typeof execPath === 'string') {
      normalized.path = execPath
    }
    return normalized
  } catch {
    return null
  }
}

// ─── 解析 ────────────────────────────────────────────────────────────────

/**
 * 把 RuntimeConfig 解析成可用于 spawn 的 RuntimeSpec。
 * 任何异常（配置缺省、kind 不识别、path 不存在）→ 回退 defaultRuntimeSpec()。
 */
/**
 * 任务运行时的兼容性判定。
 *
 * 规范 `runner-runtime`「运行时能力的如实告知」要求：不兼容时 **MUST NOT 让它表现为
 * 任务启动后的莫名崩溃**，而要在选择时即告知。此前没有这道判定——配置
 * `kind: "node"` 会被照单全收，然后 worker 一起来就死，daemon 只看到短命退出、
 * 每 2 秒重启一次（无退避、无熔断）。用户完全无从知道原因。
 *
 * 当前**只有 electron 可用**，原因不是"没测过"，而是实测不通：
 *   worker 的进程入口是 electron-vite 产出的 `out/main/index.js`（CJS），
 *   其依赖链里有 ESM 包（如 `@geekgeekrun/client-sdk`）。Electron 自带的 Node
 *   能加载，**原生 Node 20 直接 `ERR_REQUIRE_ESM`**——连 `import { app } from
 *   'electron'` 那一步都到不了。
 *
 * 解除条件：worker 入口与 Electron 解耦（产出 ESM，或不再 import electron）。
 * 在那之前放开任何非 electron 运行时都是给用户挖坑。
 */
export function getRuntimeIncompatibility(kind: RuntimeKind): string | null {
  if (kind === 'electron') return null
  return (
    `当前任务入口只能在 Electron 运行时下启动：它是 CJS 产物但依赖链中含 ESM 包，` +
    `原生 Node/Bun/Deno 会直接 ERR_REQUIRE_ESM。` +
    `解除条件是 worker 入口与 Electron 解耦。`
  )
}

export function resolveRuntimeSync(
  config: RuntimeConfig | null = readRuntimeConfig()
): RuntimeSpec {
  if (!config) return defaultRuntimeSpec()

  const kind = config.kind ?? 'electron'

  switch (kind) {
    case 'electron':
      // 默认分支，与变更前逐字节一致
      return defaultRuntimeSpec()

    case 'node':
    case 'bun':
    case 'deno':
    case 'custom': {
      // 兼容性优先于路径校验：就算路径没问题，当前也跑不起来（见
      // getRuntimeIncompatibility 的说明）。回退默认并**明确告知**，
      // 而不是放行然后让 worker 起来就死。
      const incompatible = getRuntimeIncompatibility(kind)
      if (incompatible) {
        console.warn(`[runtime] 已忽略配置的运行时 "${kind}"，回退到 electron：${incompatible}`)
        return defaultRuntimeSpec()
      }
      const execPath = config.path
      if (!execPath || !fs.existsSync(execPath)) {
        // 路径缺失或不存在 → 回退默认
        return defaultRuntimeSpec()
      }
      return buildNonElectronSpec(kind, execPath)
    }

    default:
      return defaultRuntimeSpec()
  }
}

/** 非 Electron 运行时的 spawn 参数构造。任务入口脚本路径由调用方追加。 */
export function buildNonElectronSpec(kind: RuntimeKind, execPath: string): RuntimeSpec {
  const spec: RuntimeSpec = {
    kind,
    execPath,
    args: []
  }
  if (kind === 'deno') {
    // Deno 默认拒绝文件/网络访问，需要显式授权
    // --allow-all 先放开，P8 原生依赖移除后可以细化
    spec.args = ['run', '--allow-all']
  }
  // Bun 不需要额外参数（脚本路径直接跟在 bun 后面）
  // Node 也不需要额外参数
  return spec
}

// ─── 3.5 spawn argv 推导（参数等价性验证用） ──────────────────────────────

/**
 * 给定 RuntimeSpec + 入口脚本 + 业务参数 → 推导出最终 spawn argv。
 * 同时给出「进程内 process.argv 会看到什么」以及「入口脚本 / 业务参数
 * 在 argv 中的位置」。
 *
 * 这是纯函数，不 spawn 任何进程——用来验证不同 runtime 下 argv 布局
 * 是否满足「任务代码用 indexOf 定位入口脚本再 slice 就能拿到同样的
 * 业务参数」这一等价性约束。
 */

// ─── 探测 ────────────────────────────────────────────────────────────────

const PROBE_TIMEOUT_MS = 3000
const probeCache = new Map<string, ProbeResult>()

/**
 * 探测一个可执行文件是否可用：spawn {execPath} --version，读 stdout 第一行。
 *
 * - 超时即视为不可用（避免损坏/交互式可执行文件拖住启动）
 * - 结果缓存到本次进程生命周期内
 */
export async function probeRuntime(execPath: string): Promise<ProbeResult> {
  const cached = probeCache.get(execPath)
  if (cached) return cached

  return new Promise<ProbeResult>((resolve) => {
    // 先判断文件是否存在
    if (!fs.existsSync(execPath)) {
      const result: ProbeResult = {
        kind: 'custom',
        execPath,
        version: '',
        ok: false,
        reason: 'executable not found'
      }
      probeCache.set(execPath, result)
      resolve(result)
      return
    }

    const child = spawn(execPath, ['--version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: PROBE_TIMEOUT_MS
    })

    let stdout = ''
    let stderr = ''
    let settled = false

    const finish = (result: ProbeResult) => {
      if (settled) return
      settled = true
      probeCache.set(execPath, result)
      resolve(result)
    }

    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString()
    })
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString()
    })

    child.once('timeout', () => {
      child.kill('SIGKILL')
      finish({
        kind: guessKind(execPath),
        execPath,
        version: stdout.trim() || stderr.trim() || '(timeout)',
        ok: false,
        reason: `probe timed out after ${PROBE_TIMEOUT_MS}ms`
      })
    })

    child.once('error', (err) => {
      finish({
        kind: 'custom',
        execPath,
        version: '',
        ok: false,
        reason: `spawn failed: ${err.message}`
      })
    })

    child.once('close', (code) => {
      const output = stdout.trim() || stderr.trim()
      if (code === 0 && output) {
        finish({
          kind: guessKind(execPath),
          execPath,
          version: output,
          ok: true
        })
      } else {
        finish({
          kind: guessKind(execPath),
          execPath,
          version: output,
          ok: false,
          reason: `exit ${code ?? 'null'}: ${output || '(no output)'}`
        })
      }
    })
  })
}

/** 从可执行文件路径猜 kind——只用于标注，不影响功能 */
function guessKind(execPath: string): RuntimeKind {
  const base = path.basename(execPath).toLowerCase()
  if (base.includes('node')) return 'node'
  if (base.includes('bun')) return 'bun'
  if (base.includes('deno')) return 'deno'
  if (base.includes('electron')) return 'electron'
  return 'custom'
}

/** 清空探测缓存——供测试用 */
export function clearProbeCache(): void {
  probeCache.clear()
}
