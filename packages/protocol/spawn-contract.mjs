/**
 * 派生界面子进程的跨进程约定。
 *
 * 守护进程要代任务派生 UI 子进程（P5 的独立模式），就得知道「argv[0] 之后还要不要
 * 传入口路径」：开发模式下 Electron 以 `electron <appPath>` 启动，必须给绝对入口路径；
 * 打包模式下 argv[0] 本身就是可执行文件，不需要。
 *
 * 这个答案只有界面进程算得出来（`app.getAppPath()`），而守护进程**不能**
 * `import { app } from 'electron'`——它在纯 Node 下也要能跑。所以由界面进程算好、
 * 经环境变量传过去，常量定义放在协议包里，两侧同取一份。
 */

/** 环境变量键。值是 JSON 字符串数组，打包模式下为 `"[]"`。 */
export const UI_ENTRY_ARGS_ENV_KEY = 'GEEKGEEKRUN_UI_ENTRY_ARGS'

/**
 * 界面应用版本号的环境变量键。
 *
 * 守护进程改为以 `ELECTRON_RUN_AS_NODE` 直接运行自己的入口后，进程里没有
 * `electron.app` 可取版本号；而锁文件、`/healthz` 与 `/api/skills` 的
 * `appVersion` 都要求与界面一致。因此由界面进程在拉起时写入，守护进程读取，
 * 缺省才回退到自身包的版本号。
 */
export const DAEMON_APP_VERSION_ENV_KEY = 'GEEKGEEKRUN_APP_VERSION'

/**
 * 解析该环境变量。
 *
 * **「打包模式的空」与「没人设置」必须分得开**，所以读不到时抛错而不是返回 `[]`：
 * 前者是正常状态，后者是派生链路没按约定装配。静默回落成空数组的代价已经付过一次——
 * P5 引入的 `GEEKGEEKRUN_APP_PATH` 从来没有写入方，缺失即 fallback，于是开发模式下
 * 每次派生 UI 都少了入口路径，Electron 以「没有 app」启动、弹出自带欢迎页；
 * 打包模式恰好不受影响，所以 E2E 全绿，问题藏了很久。
 *
 * @param {string | undefined} raw 环境变量原值
 * @returns {string[]}
 */
export function parseUiEntryArgs(raw) {
  if (raw === undefined) {
    throw new Error(
      `缺少 ${UI_ENTRY_ARGS_ENV_KEY}：守护进程不是由界面进程按约定拉起的，无法确定 Electron 入口路径。` +
        '开发模式下继续派生只会弹出 Electron 自带的欢迎页。'
    )
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`${UI_ENTRY_ARGS_ENV_KEY} 不是合法 JSON：${raw}`)
  }
  if (!Array.isArray(parsed) || parsed.some((x) => typeof x !== 'string')) {
    throw new Error(`${UI_ENTRY_ARGS_ENV_KEY} 必须是字符串数组：${raw}`)
  }
  return parsed
}
