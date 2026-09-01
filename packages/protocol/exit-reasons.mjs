/**
 * 退出原因注册表 —— 「某个退出意味着什么、该不该重启」的唯一事实来源。
 *
 * 此前 CLI（run-core/enums.mjs）与 UI（ui/src/common/enums/auto-start-chat.ts）
 * 各维护一份退出码枚举，靠人工同步；重启白名单则由 run-common.ts 手写三项经
 * 环境变量注入。本文件把三处收敛成一处。
 *
 * 注意本文件导出的是**两个互不推导的判定**，详见 README：
 *   - isKnownLegacyExitCode(n)：这个数字码是不是程序有意退出的？（CLI 守护用）
 *   - isRestartable(code)：这个原因该不该重启？（UI 守护与后续的退出原因上报用）
 */

/**
 * @typedef {object} ExitReason
 * @property {string} code             字符串主键，如 'LOGIN_STATUS_INVALID'
 * @property {number} [legacyExitCode] 迁移期内对应的旧数字退出码。**守护进程合成的
 *                                     原因没有这一项**——它们不是任务产生的退出码，
 *                                     给它们编号会诱导别人去 `process.exit(那个号)`。
 * @property {boolean} restartable     该原因下是否应当重启
 * @property {string} message          面向用户的说明
 */

/** @type {Readonly<Record<string, ExitReason>>} */
export const EXIT_REASON = Object.freeze({
  NORMAL: Object.freeze({
    code: 'NORMAL',
    legacyExitCode: 0,
    restartable: false,
    message: '正常退出'
  }),
  COOKIE_INVALID: Object.freeze({
    code: 'COOKIE_INVALID',
    legacyExitCode: 81,
    restartable: true,
    message: 'BOSS 直聘登录凭据无效'
  }),
  LOGIN_STATUS_INVALID: Object.freeze({
    code: 'LOGIN_STATUS_INVALID',
    legacyExitCode: 82,
    restartable: false,
    message: '登录状态无效，请重新登录 BOSS 直聘'
  }),
  ERR_INTERNET_DISCONNECTED: Object.freeze({
    code: 'ERR_INTERNET_DISCONNECTED',
    legacyExitCode: 83,
    restartable: true,
    message: '网络连接中断'
  }),
  ACCESS_IS_DENIED: Object.freeze({
    code: 'ACCESS_IS_DENIED',
    legacyExitCode: 84,
    restartable: true,
    message: '访问被拒绝'
  }),
  PUPPETEER_IS_NOT_EXECUTABLE: Object.freeze({
    code: 'PUPPETEER_IS_NOT_EXECUTABLE',
    legacyExitCode: 85,
    restartable: false,
    message: '未找到可用的浏览器'
  }),
  LLM_UNAVAILABLE: Object.freeze({
    code: 'LLM_UNAVAILABLE',
    legacyExitCode: 86,
    restartable: false,
    message: '没有可用的大语言模型'
  }),

  // —— 以下两条由**守护进程合成**，任务不会主动上报它们，因此没有 legacyExitCode ——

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
   * 熔断后**用户选择不再继续**。
   *
   * 与 USER_STOPPED 区分开：用户主动点停止是「我不要这个任务了」；熔断后的停止
   * 是「我知道它在反复失败，先别重启了」——两者语义不同，统计与呈现也不该混。
   *
   * 同样不配 legacyExitCode——这是守护进程的结论，不是任务产生的退出码。
   */
  USER_REFUSED_CONTINUE: Object.freeze({
    code: 'USER_REFUSED_CONTINUE',
    restartable: false,
    message: '任务反复失败，用户选择停止重启'
  })
})

const REASON_LIST = Object.values(EXIT_REASON)

/** 有旧数字退出码的那些原因（合成原因不在其中） */
const REASON_LIST_WITH_LEGACY_CODE = REASON_LIST.filter(
  (it) => typeof it.legacyExitCode === 'number'
)

/** 旧数字退出码 -> 原因 code 的反查表 */
const CODE_BY_LEGACY_EXIT_CODE = new Map(
  REASON_LIST_WITH_LEGACY_CODE.map((it) => [it.legacyExitCode, it.code])
)

/**
 * 这个数字退出码是不是注册表中已登记的、程序有意产生的退出？
 *
 * CLI 守护（daemon-main.mjs）据此决定「透传退出码而非视为崩溃」。
 * 它回答的**不是**「该不该重启」——见 isRestartable。
 *
 * @param {unknown} legacyExitCode
 * @returns {boolean} 未登记的一律为 false
 */
export function isKnownLegacyExitCode(legacyExitCode) {
  return CODE_BY_LEGACY_EXIT_CODE.has(legacyExitCode)
}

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
 * 原因 code -> 旧数字退出码
 * @param {unknown} code
 * @returns {number | undefined} 未登记时为 undefined
 */
export function toLegacyExitCode(code) {
  const reason = typeof code === 'string' ? EXIT_REASON[code] : undefined
  return reason ? reason.legacyExitCode : undefined
}

/**
 * 旧数字退出码 -> 原因 code
 * @param {unknown} legacyExitCode
 * @returns {string | undefined} 未登记时为 undefined
 */
export function fromLegacyExitCode(legacyExitCode) {
  return CODE_BY_LEGACY_EXIT_CODE.get(legacyExitCode)
}

/**
 * 「不自动重启」的旧数字退出码集合。
 *
 * @deprecated 自 P3 起**已无生产消费方**——是否重启由退出原因决定，不再由调用方
 * 预先注入一份「哪些码不重启」的清单。保留它只为兼容期内可能仍在注入该环境变量的
 * 外部调用方，随 P8 删除旧数字码兼容层时一并移除。
 *
 * @returns {number[]}
 */
export function getNoAutoRestartLegacyExitCodes() {
  return REASON_LIST_WITH_LEGACY_CODE.filter(
    (it) => !it.restartable && it.legacyExitCode !== 0
  ).map((it) => it.legacyExitCode)
}

/**
 * 构造与迁移前手写枚举同构的双向映射对象：名 -> 码，且 码 -> 名。
 *
 * CLI 的 enums.mjs 与 UI 的 auto-start-chat.ts 都以此为唯一来源，调用点无需改动。
 *
 * @returns {Record<string, string | number>}
 */
export function buildLegacyExitCodeEnum() {
  /** @type {Record<string, string | number>} */
  const result = {}
  // 合成原因不进这个视图：它是旧枚举的等价物，而旧枚举里从来没有它们
  for (const reason of REASON_LIST_WITH_LEGACY_CODE) {
    result[reason.code] = reason.legacyExitCode
    result[reason.legacyExitCode] = reason.code
  }
  return result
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
 *     兼容逻辑只此一处，P8 删的时候只删这一处。
 *  4. **兜底**：没上报、也不是已知数字码 → 未上报的崩溃，判定可重启。
 *
 * 放在协议包里而不是某个守护实现里，是因为**两条链路都要用它**：UI 侧的
 * `pm/daemon.js` 与纯 CLI 的 `daemon-main.mjs`。判据只该有一份。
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

  if (isKnownLegacyExitCode(exitCode)) {
    const code = fromLegacyExitCode(exitCode)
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

