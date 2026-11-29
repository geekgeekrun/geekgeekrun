import {
  KNOWN_WORKER_MODES,
  isKnownWorkerMode,
  type KnownWorkerMode
} from '@geekgeekrun/protocol/worker-modes.mjs'
import { parseUiEntryArgs, UI_ENTRY_ARGS_ENV_KEY } from '@geekgeekrun/protocol/spawn-contract.mjs'

/**
 * 把「worker 名」解析成可 spawn 的 command/args。
 *
 * 为什么不让 MCP 自己传 command/args：
 *   那等于把「以当前用户身份执行任意命令」暴露给 Agent。规范
 *   `mcp-integration`「接口只暴露既有能力，不提供逃生舱」要求工具的
 *   作用域明确且有限，所以由守护进程替它拼这组参数。
 *
 * 参数约定与界面链路一致：
 *   `[...getReLaunchEntryArgs(), --mode=<workerId>]`
 * 其中 `getReLaunchEntryArgs()` 由界面进程算好、经
 * `GEEKGEEKRUN_UI_ENTRY_ARGS` 传给守护进程（见 protocol/spawn-contract.mjs）。
 * 也就是说，只有由界面拉起的守护进程才具备派生 worker 的条件；纯 CLI
 * 拉起的守护进程会明确失败，而不是静默派生一个没有 app 的 Electron。
 *
 * `--run-record-id` 不在这里拼：它需要先写一条运行记录（异步、要连库），
 * 由调用方（TasksController.startKnownTask）拿到 id 后追加。
 */

export class UnknownWorkerModeError extends Error {
  constructor(mode: string) {
    super(`未知的 worker：${mode}。可用的只有 ${KNOWN_WORKER_MODES.join(' / ')}`)
    this.name = 'UnknownWorkerModeError'
  }
}

export class WorkerLaunchUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkerLaunchUnavailableError'
  }
}

export interface KnownWorkerLaunch {
  command: string
  args: string[]
  env: Record<string, string>
}

/**
 * @param mode workerId
 * @param env 便于测试注入；缺省 process.env
 */
export function resolveKnownWorkerLaunch(
  mode: string,
  env: NodeJS.ProcessEnv = process.env
): KnownWorkerLaunch {
  if (!isKnownWorkerMode(mode)) {
    throw new UnknownWorkerModeError(mode)
  }

  let entryArgs: string[]
  try {
    entryArgs = parseUiEntryArgs(env[UI_ENTRY_ARGS_ENV_KEY])
  } catch (err) {
    throw new WorkerLaunchUnavailableError(
      `无法启动 ${mode}：${(err as Error).message}`
    )
  }

  // `process.argv[0]` 与默认运行时（defaultRuntimeSpec().execPath）取同一个值：
  // 在 Electron 链路里是 Electron 可执行文件，在测试/CLI 里是 node。
  // 测试可用 GEEKGEEKRUN_KNOWN_WORKER_COMMAND 覆盖，生产不需要设置。
  const command = env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND?.trim() || process.argv[0]

  return {
    command,
    args: [...entryArgs, `--mode=${mode}`],
    env: Object.fromEntries(
      Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)
    )
  }
}

export type { KnownWorkerMode }
