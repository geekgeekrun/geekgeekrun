import minimist from 'minimist'

/**
 * 第二实例的 argv 处置。
 *
 * Electron 的 `requestSingleInstanceLock()` 本就会把第二实例的 argv 送到首实例的
 * `second-instance` 事件上——但此前首实例**根本没有监听**，第二实例只是
 * `app.exit(0)`，参数就此丢失（`openSettingWindow()` 里那句
 * `// TODO: singleton lock` 记的正是这件事）。
 *
 * 后果是「用某个 `--mode` 再次启动应用」这一操作无法生效，而那正是 P5 让各助手
 * 独立成 `--mode` 的前提。
 *
 * 本阶段只做两件事：聚焦既有窗口，以及把 mode 交给调用方处置（P5 接上真正的
 * 分发）。参数解析与 `main/index.ts` 保持同一套规则。
 */

export type SecondInstanceOutcome = 'mode' | 'focused'

export interface SecondInstanceHandlers {
  /** 聚焦既有窗口 */
  focusExistingWindow: () => void
  /** 按 mode 打开对应界面。P2 不提供，P5 接上。 */
  openMode?: (mode: string) => void
}

/**
 * 从第二实例的 argv 里解出 `--mode`。
 *
 * 与 `main/index.ts` 一样按开发/生产切掉不同长度的前缀：生产下 argv[0] 是应用
 * 可执行文件，开发下还多一个入口脚本路径。
 */
export function parseModeFromArgv(argv: string[], isDev = process.env.NODE_ENV === 'development'): string | null {
  const parsed = minimist(isDev ? argv.slice(2) : argv.slice(1))
  const mode = parsed['mode']
  return typeof mode === 'string' && mode !== '' ? mode : null
}

export function handleSecondInstanceArgv(
  argv: string[],
  handlers: SecondInstanceHandlers,
  isDev?: boolean
): SecondInstanceOutcome {
  const mode = parseModeFromArgv(argv, isDev)
  if (mode && handlers.openMode) {
    handlers.openMode(mode)
    return 'mode'
  }
  // 没有 mode，或本阶段还不认这个 mode：至少让用户看到已经开着的那个窗口，
  // 而不是「点了图标什么都没发生」
  handlers.focusExistingWindow()
  return 'focused'
}
