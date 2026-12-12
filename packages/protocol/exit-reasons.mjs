/**
 * 退出原因注册表 —— 「某个退出意味着什么、该不该重启」的唯一事实来源。
 *
 * 旧数字退出码兼容层：
 *   - CODE_BY_LEGACY_EXIT_CODE 是**内部**反查表，resolveExitReason 的第 3 条兜底
 *     路径靠它把未知数字码反查成字符串 code
 *   - reason 对象上**不再挂 legacyExitCode 字段**——守护进程合成的原因没有，
 *     迁移期里程序自己也不该再 exit(数字码)
 *   - 外部函数（toLegacyExitCode / fromLegacyExitCode / buildLegacyExitCode /
 *     getNoAutoRestartLegacyExitCodes / isKnownLegacyExitCode）P8 已删
 *
 * 本文件只导出三个判定：
 *   - EXIT_REASON：完整注册表
 *   - isRestartable(code)：这个原因该不该重启
 *   - resolveExitReason({ taskId, exitCode, wasStoppedByUser, report })：一次退出到底算什么原因
 */

/**
 * @typedef {object} ExitReason
 * @property {string} code          字符串主键，如 'LOGIN_STATUS_INVALID'
 * @property {boolean} restartable  该原因下是否应当重启
 * @property {string} message       面向用户的说明
 */

/** @type {Readonly<Record<string, ExitReason>>} */
export const EXIT_REASON = Object.freeze({
  NORMAL: Object.freeze({
    code: 'NORMAL',
    restartable: false,
    message: '正常退出'
  }),
  COOKIE_INVALID: Object.freeze({
    code: 'COOKIE_INVALID',
    restartable: true,
    message: 'BOSS 直聘登录凭据无效'
  }),
  LOGIN_STATUS_INVALID: Object.freeze({
    code: 'LOGIN_STATUS_INVALID',
    restartable: false,
    message: '登录状态无效，请重新登录 BOSS 直聘'
  }),
  ERR_INTERNET_DISCONNECTED: Object.freeze({
    code: 'ERR_INTERNET_DISCONNECTED',
    restartable: true,
    message: '网络连接中断'
  }),
  ACCESS_IS_DENIED: Object.freeze({
    code: 'ACCESS_IS_DENIED',
    restartable: true,
    message: '访问被拒绝'
  }),
  BROWSER_NOT_FOUND: Object.freeze({
    code: 'BROWSER_NOT_FOUND',
    restartable: false,
    message: '未找到可用的浏览器'
  }),
  /**
   * 依赖下载子进程失败（下载源不可达、安装失败、看门狗超时……）。
   *
   * 它不是 daemon 任务，原因经 Electron IPC 回传给下载窗口；不可重启——
   * 重试由下载窗口自己的「重试」按钮发起，而不是让后台无限重来。
   */
  DEPENDENCY_DOWNLOAD_FAILED: Object.freeze({
    code: 'DEPENDENCY_DOWNLOAD_FAILED',
    restartable: false,
    message: '浏览器依赖下载失败'
  }),
  /**
   * 浏览器**初始化**连续失败，worker 内的退避重试已用尽。
   *
   * 「初始化」= 启动浏览器 + 打开初始化测试页并读到约定标记；其中任一步失败都算。
   *
   * 与 `BROWSER_NOT_FOUND` 的分界：那一个是「路径不存在 / 不是可执行文件」，压根没试；
   * 这一个是「文件在、也被执行了，但起不来」（配置成 TextEdit、启动即崩、
   * profile 写不进去……）。两者都**不可重启**——重启只是把同一轮 6 次重试再跑一遍，
   * 不会变好，不如让用户看见原因去处理。
   */
  BROWSER_LAUNCH_FAILED: Object.freeze({
    code: 'BROWSER_LAUNCH_FAILED',
    restartable: false,
    message: '浏览器初始化反复失败，已停止重试'
  }),
  LLM_UNAVAILABLE: Object.freeze({
    code: 'LLM_UNAVAILABLE',
    restartable: false,
    message: '没有可用的大语言模型'
  }),
  /**
   * 任务进程起来了，但一直连不上守护进程（锁文件缺失、WebSocket 建连失败、
   * ping 无响应……）。
   *
   * 判定为**不可重启**：同一次启动里重连只会是同一个结果；先让用户看见
   * 「无法连接守护进程」，重启应用再来一次，而不是每 2 秒静默重试。
   */
  DAEMON_HANDSHAKE_FAILED: Object.freeze({
    code: 'DAEMON_HANDSHAKE_FAILED',
    restartable: false,
    message: '任务无法连接守护进程，请重启应用后再试'
  }),

  /**
   * 今日开聊额度用尽（BOSS 返回「今日沟通人数已达上限，请明天再试」）。
   *
   * 判定为**不可重启**：同一天内再试也不会成功。此前是睡约一小时后由外层软重启，
   * 一夜里每小时重开一次浏览器却没有终止点；无人值守时这个形态既浪费又看不出结论。
   *
   * 需要次日继续的用户应配定时任务，而不是靠进程自己每小时撞一次墙。
   */
  DAILY_QUOTA_EXHAUSTED: Object.freeze({
    code: 'DAILY_QUOTA_EXHAUSTED',
    restartable: false,
    message: '今日开聊额度已用尽，请明天再试'
  }),

  /**
   * 任务进程「不是自己决定」地被要求退出：任务管理器的「退出」、`kill`、系统关机或注销……
   *
   * 这是任务**自己上报**的原因：任务在被要求退出时先把这句话告诉守护进程，再退出。
   * 它不知道（也不需要知道）具体是哪个信号，所以这里只陈述事实：被外部终止。
   *
   * 判定为**可重启**：这不是任务自己的决定，重启是默认。
   * 守护进程自己下发的停止不会落到这里——那条路径在发信号之前就已记入「用户停止」，
   * 结论由 `USER_STOPPED` 决定，压过任务的任何上报。
   */
  TERMINATED_EXTERNALLY: Object.freeze({
    code: 'TERMINATED_EXTERNALLY',
    restartable: true,
    message: '任务进程被外部终止'
  }),

  // —— 以下五条由**守护进程合成**，任务不会主动上报它们 ——

  /**
   * 任务没来得及上报就没了：崩溃、被强制终止、或上报本身失败。
   *
   * 判定为**可重启**：进程莫名其妙消失在绝大多数情况下是暂时故障，倾向恢复
   * 比倾向终止更符合预期。
   */
  UNREPORTED_CRASH: Object.freeze({
    code: 'UNREPORTED_CRASH',
    restartable: true,
    message: '任务异常退出且未能上报原因'
  }),

  /**
   * 用户主动停止。
   *
   * 这条由守护进程**在下发停止时就写下**，不等任务上报——被强杀的任务根本没有
   * 机会说话，若等它上报就会落进 UNREPORTED_CRASH（可重启），表现为「点了停止，
   * 任务却自己又起来了」。
   */
  USER_STOPPED: Object.freeze({
    code: 'USER_STOPPED',
    restartable: false,
    message: '用户主动停止'
  }),

  /**
   * 用户在看到「任务反复失败」之后选择**不再继续**。
   *
   * 与 USER_STOPPED 区分开：用户主动点停止是「我不要这个任务了」；这一条是
   * 「我知道它在反复失败，先别重启了」——两者语义不同，统计与呈现也不该混。
   *
   * 目前的生产方只有一处：浏览器启动退避耗尽后的征询弹窗（2026-10-24）——
   * 用户在那里选「中止执行」。守护进程侧的熔断状态机已移除，不会再写这个码。
   */
  USER_REFUSED_CONTINUE: Object.freeze({
    code: 'USER_REFUSED_CONTINUE',
    restartable: false,
    message: '任务反复失败，用户选择停止重启'
  }),

  /**
   * 任务失去响应：进程还活着，但在阈值时间内没有再上报心跳。
   *
   * 典型来源是电脑休眠——浏览器自动化停住、Puppeteer 反复 120s 超时，
   * 而这些超时是**未处理的 promise 拒绝**，进程并不会因此退出，于是长期占住任务名，
   * 后续所有启动都被判为「已在运行」。
   *
   * 判定为**可重启**：失能多半是暂时故障（休眠、网络栈重置），倾向恢复比倾向终止
   * 更符合预期。守护进程侧的重启是固定 2 秒、不做退避（退避只保留在浏览器启动那一层），
   * 因此反复失能时它会每 2 秒被重新拉起一次。
   */
  TASK_UNRESPONSIVE: Object.freeze({
    code: 'TASK_UNRESPONSIVE',
    restartable: true,
    message: '任务失去响应，已被回收'
  }),

  /**
   * 崩溃循环熔断：短时间内反复「起来就死」，守护进程决定不再重启。
   *
   * 与 `UNREPORTED_CRASH` 的区别很关键：后者是「没来得及上报」的兜底，**可重启**；
   * 这一条是守护进程**明确判定重启没有再试的意义**，因此不可重启。
   *
   * 判据见 `daemon-lifecycle` 的「崩溃循环的熔断」：运行不足 60 秒的重启在 10 分钟
   * 窗口内达到 10 次即触发；一次 60 秒以上的健康运行会清零计数。
   */
  RESTART_LIMIT_EXCEEDED: Object.freeze({
    code: 'RESTART_LIMIT_EXCEEDED',
    restartable: false,
    message: '任务在短时间内反复崩溃，已停止自动重启'
  })
})

/**
 * 旧数字退出码 -> 原因 code 的内部反查表。
 *
 * **只在 resolveExitReason 的兜底路径里用**：收到未知数字退出码时，用它反查成
 * 字符串 code。这张表是**硬编码**的——reason 对象不再挂 legacyExitCode 字段。
 *
 * 外部调用方一律用字符串 code，不再需要这张表的导出函数。
 */
const CODE_BY_LEGACY_EXIT_CODE = new Map([
  [0, 'NORMAL'],
  [81, 'COOKIE_INVALID'],
  [82, 'LOGIN_STATUS_INVALID'],
  [83, 'ERR_INTERNET_DISCONNECTED'],
  [84, 'ACCESS_IS_DENIED'],
  [85, 'BROWSER_NOT_FOUND'],
  [86, 'LLM_UNAVAILABLE']
])

/**
 * 这个原因下是否应当重启？
 *
 * **未登记的 code 一律返回 true**：新增的失败原因在未及登记时，应当倾向于
 * 恢复运行，而不是静默地终止任务。
 *
 * @param {unknown} code
 * @returns {boolean}
 */
export function isRestartable(code) {
  const reason = typeof code === 'string' ? EXIT_REASON[code] : undefined
  if (!reason) {
    return true
  }
  return reason.restartable
}


/**
 * 一次任务退出，到底算什么原因？
 *
 * 这是最容易做漏的地方——漏的不是「正常上报」那条路，而是进程**根本没机会说话**
 * 的那几条。四种来源按优先级排列：
 *
 *  1. **用户主动停止**：守护进程在下发停止时就写下了意图。这条必须排在上报之前——
 *     被强杀的任务没有机会上报，若等它上报就会落到第 4 条（可重启），表现为
 *     「点了停止，任务却自己又起来了」。
 *  2. **任务上报**：正常路径。
 *  3. **旧数字退出码**（兼容期）：尚未改造的调用方仍以数字码退出，按注册表反查。
 *     兼容逻辑只此一处，反查表为内部常量 CODE_BY_LEGACY_EXIT_CODE。
 *  4. **兜底**：没上报、也不是已知数字码 → 未上报的崩溃，判定可重启。
 *
 * 放在协议包里而不是某个守护实现里，是因为**两条链路都要用它**。判据只该有一份。
 */
/**
 * @param {object} params
 * @param {string} params.taskId               这一次运行的身份
 * @param {number|null} params.exitCode        进程退出码
 * @param {boolean} params.wasStoppedByUser    是否已被打上「停止意图」标记
 * @param {object|null} params.report          任务上报的原因（没有则为 null）
 * @returns {{ code: string, message: string, detail?: object,
 *            source: 'synthesized'|'reported'|'legacy-exit-code', restartable: boolean }}
 */
export function resolveExitReason({ taskId, exitCode, wasStoppedByUser, report }) {
  void taskId // 仅用于调用方日志，这里不参与判定

  if (wasStoppedByUser) {
    const reason = EXIT_REASON.USER_STOPPED
    return {
      code: reason.code,
      message: reason.message,
      source: 'synthesized',
      restartable: reason.restartable
    }
  }

  if (report && typeof report.code === 'string' && report.code !== '') {
    const known = EXIT_REASON[report.code]
    return {
      code: report.code,
      message: report.message || known?.message || report.code,
      detail: report.detail,
      source: 'reported',
      // 注册表里查不到的一律视为可重启
      restartable: isRestartable(report.code)
    }
  }

  if (CODE_BY_LEGACY_EXIT_CODE.has(exitCode)) {
    const code = CODE_BY_LEGACY_EXIT_CODE.get(exitCode)
    const known = EXIT_REASON[code]
    return {
      code,
      message: known.message,
      source: 'legacy-exit-code',
      restartable: known.restartable
    }
  }

  const fallback = EXIT_REASON.UNREPORTED_CRASH
  return {
    code: fallback.code,
    message: fallback.message,
    detail: { exitCode },
    source: 'synthesized',
    restartable: fallback.restartable
  }
}
