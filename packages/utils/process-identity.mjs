import childProcess from 'node:child_process'

/**
 * 进程身份核验 —— 用来分辨「锁文件记的那个进程还活着」与「那个进程号被别人复用了」。
 *
 * 只看「进程号是否存在」是不够的：进程号会被复用，尤其在长时间运行、频繁起进程
 * 的机器上。天真的实现会因此永久卡住——锁文件指向一个早已换了主人的进程号，
 * 守护进程于是永远认为「已经有一个实例在跑」。
 *
 * 守护进程的单例仲裁与 UI 的强制重启都要用这组能力，因此放在 utils 里供两侧共享。
 */

/** @param {number} pid */
export function isProcessAlive(pid) {
  try {
    // 信号 0 只探活、不终止
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM 说明进程存在但不属于当前用户 —— 仍算存在
    return /** @type {NodeJS.ErrnoException} */ (err)?.code === 'EPERM'
  }
}

/**
 * 查询进程启动时刻的超时。
 *
 * 这是同步调用（`spawnSync`），会阻塞调用方的事件循环；PowerShell / WMI 在少数机器上
 * 可能卡住。读不到就按「身份无法核验」处理，绝不能把界面或守护进程无限挂住。
 */
const START_TIME_QUERY_TIMEOUT_MS = 3_000

/**
 * 读进程的启动时刻（毫秒时间戳）。读不到时为 null。
 *
 * 这是交叉核验的主要依据：若该进程的启动时刻**晚于**锁文件的写入时刻，它就不可能
 * 是当初写锁的那个进程，只能是进程号被复用了。
 *
 * @param {number} pid
 * @returns {number | null}
 */
export function readProcessStartTime(pid) {
  try {
    if (process.platform === 'win32') {
      const result = childProcess.spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CreationDate.ToFileTimeUtc()`
        ],
        {
          encoding: 'utf-8',
          timeout: START_TIME_QUERY_TIMEOUT_MS,
          windowsHide: true
        }
      )
      if (result.status !== 0) {
        return null
      }
      const fileTime = Number.parseInt(String(result.stdout).trim(), 10)
      if (!Number.isFinite(fileTime) || fileTime <= 0) {
        return null
      }
      // FILETIME（100ns 自 1601-01-01）→ Unix 毫秒
      return Math.floor(fileTime / 10_000 - 11_644_473_600_000)
    }
    const result = childProcess.spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf-8',
      timeout: START_TIME_QUERY_TIMEOUT_MS,
      windowsHide: true,
      // `lstart` 的输出随 locale 变化；中文 locale 下 Date.parse 解析不了，
      // 会得到 NaN 或 0。强制 C locale 保证输出是 `Sat Dec  6 16:07:16 2026`。
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' }
    })
    if (result.status !== 0) {
      return null
    }
    const parsed = Date.parse(String(result.stdout).trim())
    // 0 会被误当成「很早启动」从而绕过 pid 复用判断；视为无法核验
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}
