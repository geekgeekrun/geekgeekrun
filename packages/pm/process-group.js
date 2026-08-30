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
 */
const childProcess = require('node:child_process')

/**
 * 优雅停止的等待时限：超过它仍未退出就升级为强制终止整组。
 *
 * 8 秒是给任务「关掉浏览器 + 上报退出原因」留的时间。实测中它**从未被用到**——
 * 两个 worker 都在收到 SIGTERM 后一两秒内退干净（见 E2E 的运行/停止用例）。
 * 它兜的是任务卡在某个同步调用里、或浏览器关不掉的情形。
 *
 * 调小的风险是把正在收尾的任务拦腰砍断（浏览器留下残骸、退出原因丢失），调大的
 * 代价只是用户点「结束任务」后多等一会儿——因此宁可偏大。
 */
const STOP_GRACE_MS = 8000

const isWindows = process.platform === 'win32'

/**
 * 派生一个自成清理单位的子进程。
 *
 * Windows 上**不**用 `detached`：那会给控制台程序另开一个窗口，而这里要的是
 * 后台运行；Windows 侧的整树终止交给 `taskkill /T`。
 */
function spawnInOwnGroup(command, args, options = {}) {
  return childProcess.spawn(command, args, {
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
function readProcessGroupId(pid) {
  try {
    const result = childProcess.spawnSync('ps', ['-o', 'pgid=', '-p', String(pid)], {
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
function resolveSafeGroupId(child) {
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
function killTree(child, signal = 'SIGTERM') {
  if (!child || typeof child.pid !== 'number' || child.exitCode !== null) {
    return 'noop'
  }

  if (isWindows) {
    // Windows 上没有 POSIX 式的可拦截信号：
    // - taskkill /PID <pid>（不带 /F）对 Node.js 无效——它只给 GUI 窗口发 WM_CLOSE，
    //   对控制台程序返回 "This process can only be terminated forcefully"；
    // - process.kill(pid, 'SIGTERM') 能杀掉同控制台组的子进程（等价于 Ctrl+C），
    //   但**不会**触发 SIGTERM handler，进程直接 exit(1)；
    // - taskkill /F /PID <pid> /T 是唯一可靠的整树强杀手段。
    // 因此 Windows 上的 "优雅" 阶段是：
    //   先 process.kill(child.pid, 'SIGTERM') 杀父进程（立即退出，exit/beforeExit 逻辑照常跑）；
    //   若 child 还活着（罕见：脱离了控制台组或被守护），再退落 taskkill /PID；
    // 升级阶段是 taskkill /F /T 递归强杀整树。
    const force = signal === 'SIGKILL' || signal === 'SIGABRT' || signal === 'force'
    if (force) {
      try {
        childProcess.spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore'
        })
        return 'tree'
      } catch {
        // 落到单进程终止
      }
    } else {
      // 优雅阶段：先尝试 process.kill（对同控制台组的 Node.js 能杀）
      try {
        process.kill(child.pid, signal)
        return 'single'
      } catch {
        // 落到 taskkill /PID（不带 /F）—— 虽然对 Node.js 通常没用，
        // 但说不定对非 Node 进程有效
        try {
          childProcess.spawnSync('taskkill', ['/PID', String(child.pid)], {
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
function stopWithEscalation(child, { graceMs = STOP_GRACE_MS, onEscalate } = {}) {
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
 * 前两道（进程组 / taskkill /T）都依赖「守护进程还认得这棵树」。当建组失败、
 * 或进程被别的东西重新 reparent 时，它们会落空。此时唯一还成立的线索是任务
 * 自己留在命令行里的标记——`taskId` 是 uuid，不会误伤无关进程。
 *
 * 这条不是主路径，更多是**可观测性**：它同时让「到底是谁留下的残骸」变得可查。
 *
 * @param {string} marker 要匹配的标记（应当是 taskId 这类足够独特的串）
 * @returns {number[]} 被终止的 pid 列表
 */
function killProcessesMatching(marker) {
  if (typeof marker !== 'string' || marker.length < 8) {
    // 太短的标记有误伤风险，直接拒绝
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
function findProcessesMatching(marker) {
  try {
    const result = isWindows
      ? childProcess.spawnSync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${marker}*' } | ForEach-Object { $_.ProcessId }`
          ],
          { encoding: 'utf-8' }
        )
      : childProcess.spawnSync('ps', ['-A', '-o', 'pid=,command='], { encoding: 'utf-8' })
    if (result.status !== 0 || !result.stdout) {
      return []
    }
    return String(result.stdout)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => (isWindows ? line : line.includes(marker)))
      .map((line) => Number.parseInt(line, 10))
      .filter((pid) => Number.isFinite(pid) && pid !== process.pid)
  } catch {
    return []
  }
}

module.exports = {
  STOP_GRACE_MS,
  findProcessesMatching,
  killProcessesMatching,
  spawnInOwnGroup,
  readProcessGroupId,
  resolveSafeGroupId,
  killTree,
  stopWithEscalation
}

/*
 * 关于 Windows Job Object
 * ----------------------
 * 设计里首选的是 Job Object 配 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`：句柄关闭时
 * 由系统负责杀光作业内全部进程，因此**守护进程被强杀**时后代也不会残留。
 *
 * 它需要一个原生绑定，而本仓库刚为「守护进程不依赖原生模块」付过代价（见 P1
 * design D7 与 CLAUDE.md 的双 ABI 说明）。`taskkill /T` 覆盖不了「守护进程突然
 * 消失」这一种情形——那时没有人来执行它。
 *
 * 该情形在两个平台上目前都由**任务自己的失联自杀**兜底（与守护进程的连接断开
 * 即退出）。Job Object 会让 Windows 上多一层操作系统级的保证，属可选增强，
 * 留待需要时再引入。
 */
