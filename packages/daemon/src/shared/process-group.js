/**
 * 进程组级清理 —— 因为任务派生的浏览器不是守护进程的子进程。
 *
 * `stopWorker` 此前只对 worker 自己 `kill('SIGTERM')`。worker 派生浏览器，
 * Chromium 又会再派生 renderer / GPU 一串后代；它们对守护进程而言是孙子甚至
 * 曾孙，逐个 PID 追杀既不可靠也不可维护。操作系统已经提供了正确的原语。
 *
 * 两个平台的形态不同：
 *  - **POSIX**：`detached: true` 让任务自成新进程组（组长即它自己，pgid === pid），
 *    `process.kill(-pgid, sig)` 一次带走整组。
 *  - **Windows**：`taskkill /PID <pid> /T /F` 按进程树递归终止。
 *
 * 关于 Windows Job Object 的现状见本文件末尾的说明。
 *
 * P8：从 `packages/pm/process-group.js` 迁入 daemon 包，改 ESM。
 */
import childProcess from 'node:child_process'

const { spawn, spawnSync } = childProcess

/**
 * 优雅停止的**默认**等待时限：超过它仍未退出就升级为强制终止整组。
 *
 * 这个 8 秒兜的是**守护进程自己发起的终止**（目前只有失能回收
 * `reclaimUnresponsiveTask`）——那里没有人在等，宁可偏大，也不要把正在收尾的任务
 * 拦腰砍断（浏览器留下残骸、退出原因丢失）。
 *
 * **用户主动停止另有一个更短的时限**（`USER_STOP_GRACE_MS`，见 task-manager），
 * 因为有一个人在盯着转圈的按钮。两个数刻意分开：调其中一个不该顺带影响另一个。
 *
 * 早先这里写着「实测中它从未被用到」——2026-10-24 的日志推翻了这个说法：
 * 当天两次停止都在 SIGTERM 后等满了 8 秒才强杀（`escalated to group`，
 * 10:23:36→10:23:44、10:37:18→10:37:26）。worker 卡在浏览器崩溃-重启循环里时，
 * 退出路径会被拖住，宽限期不是「兜底」，而是真会被吃满的等待。
 */
export const STOP_GRACE_MS = 8000

const isWindows = process.platform === 'win32'

/**
 * 派生一个自成清理单位的子进程。
 *
 * Windows 上**不**用 `detached`：那会给控制台程序另开一个窗口，而这里要的是
 * 后台运行；Windows 侧的整树终止交给 `taskkill /T`。
 */
export function spawnInOwnGroup(command, args, options = {}) {
  return spawn(command, args, {
    ...options,
    detached: !isWindows
  })
}

/**
 * 读一个进程的进程组 id。
 *
 * Node 没有 `getpgid`（只有 `getgid`，那是**用户组**，完全是另一回事）。
 * 因此只能问系统：`ps -o pgid= -p <pid>`。
 *
 * @returns {number|null} 读不到（进程已退出、平台不支持 ps）时为 null
 */
export function readProcessGroupId(pid) {
  try {
    const result = spawnSync('ps', ['-o', 'pgid=', '-p', String(pid)], {
      encoding: 'utf-8'
    })
    if (result.status !== 0) {
      return null
    }
    const parsed = Number.parseInt(String(result.stdout).trim(), 10)
    return Number.isFinite(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * 取该子进程的进程组 id，并确认它**不是**守护进程自己的组。
 *
 * 这道校验不是形式主义：若派生时建组失败（平台调用被拒、被容器策略限制……），
 * 子进程会留在守护进程所在的组里，此时 `kill(-pgid)` 就是一次**自杀**——守护
 * 进程连同它管的所有任务一起没。宁可退回单进程终止。
 *
 * @returns {number|null} 可安全用于组终止的 pgid；不可用时为 null
 */
export function resolveSafeGroupId(child) {
  if (isWindows || !child || typeof child.pid !== 'number') {
    return null
  }
  const childGroupId = readProcessGroupId(child.pid)
  if (childGroupId === null) {
    return null
  }
  const ownGroupId = readProcessGroupId(process.pid)
  if (ownGroupId === null || childGroupId === ownGroupId) {
    return null
  }
  return childGroupId
}

/**
 * 终止一个任务及其全部后代。
 *
 * @returns {'group'|'tree'|'single'|'noop'} 实际走了哪条路径，便于日志与测试断言
 */
export function killTree(child, signal = 'SIGTERM') {
  if (!child || typeof child.pid !== 'number' || child.exitCode !== null) {
    return 'noop'
  }

  if (isWindows) {
    const force = signal === 'SIGKILL' || signal === 'SIGABRT' || signal === 'force'
    if (force) {
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore'
        })
        return 'tree'
      } catch {
        // 落到单进程终止
      }
    } else {
      try {
        process.kill(child.pid, signal)
        return 'single'
      } catch {
        try {
          spawnSync('taskkill', ['/PID', String(child.pid)], {
            stdio: 'ignore'
          })
          return 'single'
        } catch {
          // 继续往下落到 child.kill
        }
      }
    }
  } else {
    const groupId = resolveSafeGroupId(child)
    if (groupId !== null) {
      try {
        process.kill(-groupId, signal)
        return 'group'
      } catch {
        // 组已不存在，或权限不足：落到单进程终止
      }
    }
  }

  try {
    child.kill(signal)
    return 'single'
  } catch {
    return 'noop'
  }
}

/**
 * 优雅停止 → 超时升级为强杀。
 *
 * 先按信号请求退出，给任务时间自己关掉浏览器并上报；`graceMs` 之后仍在，
 * 就不再客气。返回一个可取消的句柄——任务自己退出时应当取消，免得定时器
 * 空转到点去杀一个早已不存在的 pid（在 pid 复用的机器上，那是会误伤的）。
 */
export function stopWithEscalation(child, { graceMs = STOP_GRACE_MS, onEscalate } = {}) {
  const first = killTree(child, 'SIGTERM')
  if (first === 'noop') {
    return { cancel: () => {} }
  }

  const timer = setTimeout(() => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return
    }
    const path = killTree(child, 'SIGKILL')
    onEscalate?.(path)
  }, graceMs)
  timer.unref?.()

  const cancel = () => clearTimeout(timer)
  child.once('exit', cancel)
  return { cancel }
}

/**
 * 第三道兜底：按命令行里的标记定位并清理残骸。
 *
 * @param {string} marker 要匹配的标记（应当是 taskId 这类足够独特的串）
 * @returns {number[]} 被终止的 pid 列表
 */
/**
 * marker 的字符集白名单。
 *
 * marker 会被拼进 Windows 分支的 PowerShell 命令串。目前的调用方只传 taskId
 * （uuid），但「目前只传 uuid」不是一道防线——限定字符集才是。
 */
const SAFE_MARKER = /^[A-Za-z0-9._-]+$/

export function killProcessesMatching(marker) {
  if (typeof marker !== 'string' || marker.length < 8 || !SAFE_MARKER.test(marker)) {
    return []
  }
  const pids = findProcessesMatching(marker)
  const killed = []
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL')
      killed.push(pid)
    } catch {
      // 已经没了
    }
  }
  return killed
}

/** 列出命令行含指定标记的进程 pid（不含本进程）。 */
export function findProcessesMatching(marker) {
  if (typeof marker !== 'string' || !SAFE_MARKER.test(marker)) {
    return []
  }
  try {
    const result = isWindows
      ? spawnSync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${marker}*' } | ForEach-Object { $_.ProcessId }`
          ],
          { encoding: 'utf-8' }
        )
      : spawnSync('ps', ['-A', '-o', 'pid=,command='], { encoding: 'utf-8' })
    if (result.status !== 0 || !result.stdout) {
      return []
    }
    return String(result.stdout)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => (isWindows ? line : line.includes(marker)))
      .map((line) => Number.parseInt(line, 10))
      // Windows：marker 本身就在 PowerShell 的命令串里，PowerShell 会匹配到自己。
      // 排除查询进程与当前进程，避免「marker 不存在」也返回一个 pid。
      .filter((pid) => Number.isFinite(pid) && pid !== process.pid && pid !== result.pid)
  } catch {
    return []
  }
}

/*
 * 关于 Windows Job Object
 * ----------------------
 * 设计里首选的是 Job Object 配 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`：句柄关闭时
 * 由系统负责杀光作业内全部进程，因此**守护进程被强杀**时后代也不会残留。
 *
 * 该情形在两个平台上目前都由**任务自己的失联自杀**兜底（与守护进程的连接断开
 * 即退出）。Job Object 会让 Windows 上多一层操作系统级的保证，属可选增强，
 * 留待需要时再引入。
 */
