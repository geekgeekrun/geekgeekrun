import { describe, it, expect } from 'vitest'
import {
  EXIT_REASON,
  isRestartable,
  resolveExitReason
} from './exit-reasons.mjs'

// 守护进程合成的原因：任务不会主动上报它们
const SYNTHESIZED = ['UNREPORTED_CRASH', 'USER_STOPPED', 'USER_REFUSED_CONTINUE', 'TASK_UNRESPONSIVE', 'RESTART_LIMIT_EXCEEDED']

describe('注册表取值', () => {
  it('注册表 = 任务产生的原因（12 项）+ 守护进程合成的原因（5 项）', () => {
    expect(Object.keys(EXIT_REASON).sort()).toEqual(
      [
        'NORMAL',
        'COOKIE_INVALID',
        'LOGIN_STATUS_INVALID',
        'ERR_INTERNET_DISCONNECTED',
        'ACCESS_IS_DENIED',
        'BROWSER_NOT_FOUND',
        'BROWSER_LAUNCH_FAILED',
        'DEPENDENCY_DOWNLOAD_FAILED',
        'LLM_UNAVAILABLE',
        'DAEMON_HANDSHAKE_FAILED',
        'DAILY_QUOTA_EXHAUSTED',
        'TERMINATED_EXTERNALLY',
        ...SYNTHESIZED
      ].sort()
    )
  })

  it('TERMINATED_EXTERNALLY 是任务**自己上报**的原因，判定为可重启', () => {
    // 任务进程被外部终止（任务管理器、系统关机……）——不是任务自己的决定，重启是默认
    expect(EXIT_REASON.TERMINATED_EXTERNALLY.restartable).toBe(true)
    expect(EXIT_REASON.TERMINATED_EXTERNALLY.message.length).toBeGreaterThan(0)
  })

  it('TASK_UNRESPONSIVE 判定为可重启——失能多半是暂时故障，重启比终止更符合预期', () => {
    expect(EXIT_REASON.TASK_UNRESPONSIVE.restartable).toBe(true)
  })

  it('每条都自带 code / restartable / message，没有 legacyExitCode 字段', () => {
    for (const [key, reason] of Object.entries(EXIT_REASON)) {
      expect(reason.code).toBe(key)
      expect(typeof reason.restartable).toBe('boolean')
      expect(reason.message.length).toBeGreaterThan(0)
      expect('legacyExitCode' in reason).toBe(false)
    }
  })
})

describe('isRestartable 判定', () => {
  it('未登记的 code 判定为可重启（包括空串 / undefined）', () => {
    expect(isRestartable('WHATEVER_NEW')).toBe(true)
    expect(isRestartable('')).toBe(true)
    expect(isRestartable(undefined)).toBe(true)
  })

  it('终态原因不可重启', () => {
    expect(isRestartable('NORMAL')).toBe(false)
    expect(isRestartable('LOGIN_STATUS_INVALID')).toBe(false)
    expect(isRestartable('BROWSER_NOT_FOUND')).toBe(false)
    // 文件在、也能执行，但起不来：重启只是把同一轮重试再跑一遍，不会变好
    expect(isRestartable('BROWSER_LAUNCH_FAILED')).toBe(false)
    // 下载失败由下载窗口的重试按钮负责，不让后台无限重来
    expect(isRestartable('DEPENDENCY_DOWNLOAD_FAILED')).toBe(false)
    expect(isRestartable('LLM_UNAVAILABLE')).toBe(false)
    expect(isRestartable('DAEMON_HANDSHAKE_FAILED')).toBe(false)
  })

  it('可重启原因', () => {
    expect(isRestartable('COOKIE_INVALID')).toBe(true)
    expect(isRestartable('ERR_INTERNET_DISCONNECTED')).toBe(true)
    expect(isRestartable('ACCESS_IS_DENIED')).toBe(true)
  })

  // 守护进程合成原因的 restartable 在这层独立于合成行为
  it('UNREPORTED_CRASH（合成）可重启——崩溃是暂时故障', () => {
    expect(isRestartable('UNREPORTED_CRASH')).toBe(true)
  })

  it('USER_STOPPED（合成）不可重启——用户明确意图', () => {
    expect(isRestartable('USER_STOPPED')).toBe(false)
  })

  it('RESTART_LIMIT_EXCEEDED（合成）不可重启——熔断就是决定不再自动拉起', () => {
    expect(isRestartable('RESTART_LIMIT_EXCEEDED')).toBe(false)
    expect(EXIT_REASON.RESTART_LIMIT_EXCEEDED.message.length).toBeGreaterThan(0)
  })

  it('DAILY_QUOTA_EXHAUSTED 不可重启——同一天再试也不会成功', () => {
    expect(isRestartable('DAILY_QUOTA_EXHAUSTED')).toBe(false)
    expect(EXIT_REASON.DAILY_QUOTA_EXHAUSTED.message.length).toBeGreaterThan(0)
  })
})

describe('USER_REFUSED_CONTINUE —— 原因码保留，熔断状态机已移除', () => {
  it('restartable === false — 拒绝继续就不该再被自动拉起来', () => {
    expect(isRestartable('USER_REFUSED_CONTINUE')).toBe(false)
  })

  it('resolveExitReason 不会自然产出它——它不是任何一条合成路径的结论', () => {
    // resolveExitReason 的四条路：用户停止 > 任务上报 > 旧数字码 > 崩溃兜底
    // 没有一条会走到 USER_REFUSED_CONTINUE；它过去由熔断状态机显式写入，
    // 该状态机已于 2026-10-24 移除，这个原因码因此目前没有生产方
    expect(resolveExitReason({ taskId: 't', exitCode: null, wasStoppedByUser: false, report: null }).code).not.toBe('USER_REFUSED_CONTINUE')
  })
})

describe('包的形态约束', () => {
  it('注册表被冻结，运行期不可篡改', () => {
    expect(Object.isFrozen(EXIT_REASON)).toBe(true)
    expect(Object.isFrozen(EXIT_REASON.NORMAL)).toBe(true)
  })
})


/**
 * 重启是默认，不重启是少数——而且必须显式声明。
 *
 * 这条是产品判断，不是实现细节：需要重启的场景远多于不需要的。长时运行的任务
 * 因为各种原因没了（网络抖动、被杀、崩溃、休眠后卡死……），绝大多数时候用户要的是
 * 「它自己恢复」；真正不该重启的只有两类——**重启也没有意义**（正常结束、登录态无效、
 * 找不到浏览器、没有可用模型：再来一次还是同样的结果，需要用户先处理），
 * 以及**用户明确不要**（主动停止、熔断后选择不再继续）。
 *
 * 把这个集合钉成精确的清单，是为了让「新增一个原因」默认落在重启这一侧：
 * 谁要往不重启里加一条，得在这里显式改一行，并说得出为什么重启对它没有意义。
 */
describe('退出码非 0（含无退出码）即异常且可重启；不重启是少数且显式', () => {
  const NON_RESTARTABLE = [
    'NORMAL',
    'LOGIN_STATUS_INVALID',
    'BROWSER_NOT_FOUND',
    'BROWSER_LAUNCH_FAILED',
    'DEPENDENCY_DOWNLOAD_FAILED',
    'LLM_UNAVAILABLE',
    'DAEMON_HANDSHAKE_FAILED',
    'DAILY_QUOTA_EXHAUSTED',
    'USER_STOPPED',
    'USER_REFUSED_CONTINUE',
    'RESTART_LIMIT_EXCEEDED'
  ]

  it('不可重启的原因恰好是这十条', () => {
    const actual = Object.values(EXIT_REASON)
      .filter((r) => !r.restartable)
      .map((r) => r.code)
      .sort()
    expect(actual).toEqual([...NON_RESTARTABLE].sort())
  })

  it('未登记的原因默认可重启——新的失败原因在登记之前倾向于恢复，而不是静默终止', () => {
    expect(isRestartable('SOME_REASON_NOBODY_REGISTERED')).toBe(true)
  })

  /**
   * 「没有说明的退出」按未上报崩溃处理，可重启。这里把能想到的非 0 退出码与信号逐个过一遍：
   * 143 = SIGTERM、137 = SIGKILL、130 = SIGINT、127 = 找不到命令、80 = 依赖下载的旧码、
   * null = 被信号杀死（退出码为空）。
   *
   * 退出码 **0** 是此处唯一的例外（见下一条）。
   */
  it.each([1, 2, 80, 127, 130, 137, 143, 255, null])(
    '未上报、退出码 %s → 未上报崩溃，可重启',
    (exitCode) => {
      const r = resolveExitReason({ exitCode, wasStoppedByUser: false, report: null })
      expect(r.code).toBe('UNREPORTED_CRASH')
      expect(r.restartable).toBe(true)
    }
  )

  it('**退出码 0 即正常退出**：未上报的 0 被记为 NORMAL、不重启', () => {
    // 产品口径（用户拍板）：退出码为 0 才算正常；只要不是 0——包括没有退出码
    // （被信号杀死时为 null）——一律算异常。上面那组非 0 / null 的用例钉的是「异常」这一半，
    // 这条钉的是「正常」这一半。
    //
    // 这条口径要成立，worker 被杀时就不能以 0 退出：Electron 对 SIGTERM / SIGINT / SIGHUP
    // 默认都以 0 退出（实测）。靠 `before-quit` 上的守卫改成非 0，不认具体信号
    // （见 ui/src/main/utils/unexpected-quit-guard.ts）。
    const r = resolveExitReason({ exitCode: 0, wasStoppedByUser: false, report: null })
    expect(r.code).toBe('NORMAL')
    expect(r.restartable).toBe(false)
  })

  it('用户主动停止压过一切退出码：143 也是 USER_STOPPED，不重启', () => {
    const r = resolveExitReason({ exitCode: 143, wasStoppedByUser: true, report: null })
    expect(r.code).toBe('USER_STOPPED')
    expect(r.restartable).toBe(false)
  })
})
