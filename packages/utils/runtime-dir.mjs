import os from 'node:os'
import path from 'node:path'

/**
 * 运行时根目录的环境变量键。设置它可把配置/存储/缓存/日志/数据库整体
 * 指向自定义位置；未设置时回退到 `os.homedir()/.geekgeekrun`。
 */
export const RUNTIME_DIR_ENV_KEY = 'GEEKGEEKRUN_HOME'

const DEFAULT_DIR_NAME = '.geekgeekrun'

/** 展开前导 `~` / `~/` 为用户主目录。其它形式原样返回。 */
function expandHome(p) {
  if (p === '~') {
    return os.homedir()
  }
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(os.homedir(), p.slice(2))
  }
  return p
}

/**
 * 解析运行时根目录（纯函数，无副作用）：
 *  - `GEEKGEEKRUN_HOME` 设置且去空白后非空 → 展开 `~/` 并 `path.resolve` 为绝对路径；
 *  - 否则回退 `path.join(os.homedir(), '.geekgeekrun')`（与历史行为逐字节一致）。
 */
export function getRuntimeFolderPath() {
  const raw = process.env[RUNTIME_DIR_ENV_KEY]
  if (typeof raw === 'string' && raw.trim() !== '') {
    return path.resolve(expandHome(raw.trim()))
  }
  return path.join(os.homedir(), DEFAULT_DIR_NAME)
}

/**
 * 在进程入口调用一次：解析出**绝对**运行时根目录并写回
 * `process.env.GEEKGEEKRUN_HOME`，使随后 spawn 的子进程（守护/worker/登录）
 * 经环境变量透传继承到同一目录。返回该绝对路径。
 */
export function normalizeRuntimeDirEnv() {
  const resolved = getRuntimeFolderPath()
  process.env[RUNTIME_DIR_ENV_KEY] = resolved
  return resolved
}
