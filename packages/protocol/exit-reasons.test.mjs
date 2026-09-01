import { describe, it, expect } from 'vitest'
import {
  EXIT_REASON,
  isKnownLegacyExitCode,
  isRestartable,
  toLegacyExitCode,
  fromLegacyExitCode,
  getNoAutoRestartLegacyExitCodes,
  buildLegacyExitCodeEnum,
  resolveExitReason
} from './exit-reasons.mjs'

// 迁移前两份手写枚举的并集（CLI 侧 6 项 + UI 侧独有的 LLM_UNAVAILABLE）。
// 这七条是**任务自己产生**的退出，因此都带旧数字码。
const EXPECTED_LEGACY = {
  NORMAL: 0,
  COOKIE_INVALID: 81,
  LOGIN_STATUS_INVALID: 82,
  ERR_INTERNET_DISCONNECTED: 83,
  ACCESS_IS_DENIED: 84,
  PUPPETEER_IS_NOT_EXECUTABLE: 85,
  LLM_UNAVAILABLE: 86
}

// 守护进程合成的原因：任务不会主动上报它们
const SYNTHESIZED = ['UNREPORTED_CRASH', 'USER_STOPPED', 'USER_REFUSED_CONTINUE']

describe('注册表取值', () => {
  it.each(Object.entries(EXPECTED_LEGACY))('%s 的 legacyExitCode === %i', (code, legacy) => {
    expect(EXIT_REASON[code].legacyExitCode).toBe(legacy)
  })

  it('带旧数字码的 code 集合恰为迁移前两份枚举的并集', () => {
    const withLegacy = Object.values(EXIT_REASON)
      .filter((it) => typeof it.legacyExitCode === 'number')
      .map((it) => it.code)
    expect(withLegacy.sort()).toEqual(Object.keys(EXPECTED_LEGACY).sort())
  })

  it('注册表 = 任务产生的原因 + 守护进程合成的原因', () => {
    expect(Object.keys(EXIT_REASON).sort()).toEqual(
      [...Object.keys(EXPECTED_LEGACY), ...SYNTHESIZED].sort()
    )
  })

  it('每条都自带 code / restartable / message', () => {
    for (const [key, reason] of Object.entries(EXIT_REASON)) {
      expect(reason.code).toBe(key)
      expect(typeof reason.restartable).toBe('boolean')
      expect(reason.message.length).toBeGreaterThan(0)
    }
  })
})

describe('双向映射往返一致', () => {
  it.each(Object.entries(EXPECTED_LEGACY))('%s <-> %i', (code, legacy) => {
    expect(toLegacyExitCode(code)).toBe(legacy)
    expect(fromLegacyExitCode(legacy)).toBe(code)
  })

  it('未登记的输入返回 undefined 而非抛错', () => {
    expect(toLegacyExitCode('WHATEVER_NEW')).toBeUndefined()
    expect(fromLegacyExitCode(999)).toBeUndefined()
    expect(toLegacyExitCode(undefined)).toBeUndefined()
  })
})

describe('两个判定互不推导', () => {
  it('未登记的 code 判定为可重启', () => {
    expect(isRestartable('WHATEVER_NEW')).toBe(true)
    expect(isRestartable('')).toBe(true)
    expect(isRestartable(undefined)).toBe(true)
  })

  it('终态原因不可重启', () => {
    expect(isRestartable('NORMAL')).toBe(false)
    expect(isRestartable('LOGIN_STATUS_INVALID')).toBe(false)
    expect(isRestartable('PUPPETEER_IS_NOT_EXECUTABLE')).toBe(false)
    expect(isRestartable('LLM_UNAVAILABLE')).toBe(false)
  })

  it('可重启原因', () => {
    expect(isRestartable('COOKIE_INVALID')).toBe(true)
    expect(isRestartable('ERR_INTERNET_DISCONNECTED')).toBe(true)
    expect(isRestartable('ACCESS_IS_DENIED')).toBe(true)
  })

  it('未登记的数字码不算有意退出', () => {
    expect(isKnownLegacyExitCode(999)).toBe(false)
    expect(isKnownLegacyExitCode(null)).toBe(false)
  })

  it('已登记的数字码算有意退出', () => {
    for (const legacy of Object.values(EXPECTED_LEGACY)) {
      expect(isKnownLegacyExitCode(legacy)).toBe(true)
    }
  })

  // 这条是两条守护链路差异的形式化：CLI 问「是否有意退出」，UI 问「该不该重启」
  it('COOKIE_INVALID 既是有意退出、又可重启（两个判定各自独立）', () => {
    expect(isKnownLegacyExitCode(81)).toBe(true)
    expect(isRestartable('COOKIE_INVALID')).toBe(true)
  })
})

describe('不重启集合派生', () => {
  it('恰为 {82, 85, 86}，与迁移前 run-common.ts 手写的三项一致', () => {
    expect([...getNoAutoRestartLegacyExitCodes()].sort((a, b) => a - b)).toEqual([82, 85, 86])
  })

  it('不含表示正常退出的 0（守护侧集合初始已含 0）', () => {
    expect(getNoAutoRestartLegacyExitCodes()).not.toContain(0)
  })

  it('集合内每一项都确实不可重启', () => {
    for (const legacy of getNoAutoRestartLegacyExitCodes()) {
      expect(isRestartable(fromLegacyExitCode(legacy))).toBe(false)
    }
  })
})

describe('派生视图与旧枚举等价', () => {
  const derived = buildLegacyExitCodeEnum()

  it.each(Object.entries(EXPECTED_LEGACY))('名 -> 码：%s === %i', (code, legacy) => {
    expect(derived[code]).toBe(legacy)
  })

  it.each(Object.entries(EXPECTED_LEGACY))('码 -> 名：%i 反查回 %s', (code, legacy) => {
    expect(derived[legacy]).toBe(code)
  })

  it('条目数为 名数 + 码数（无键冲突）', () => {
    expect(Object.keys(derived).length).toBe(Object.keys(EXPECTED_LEGACY).length * 2)
  })

  it('数值型 value 恰为全部退出码集合', () => {
    const numericValues = Object.values(derived)
      .filter((it) => typeof it === 'number')
      .sort((a, b) => a - b)
    expect(numericValues).toEqual(Object.values(EXPECTED_LEGACY).sort((a, b) => a - b))
  })

  it('每次调用返回独立对象，调用方改动不污染注册表', () => {
    const a = buildLegacyExitCodeEnum()
    a.NORMAL = 999
    expect(buildLegacyExitCodeEnum().NORMAL).toBe(0)
  })
})

describe('守护进程合成的原因', () => {
  it.each(SYNTHESIZED)('%s 没有 legacyExitCode——它不是任务产生的退出码', (code) => {
    expect(EXIT_REASON[code].legacyExitCode).toBeUndefined()
    expect(toLegacyExitCode(code)).toBeUndefined()
  })

  // 进程莫名其妙消失，绝大多数情况下是暂时故障：倾向恢复比倾向终止更符合预期
  it('UNREPORTED_CRASH 可重启', () => {
    expect(isRestartable('UNREPORTED_CRASH')).toBe(true)
  })

  // 这条是「点了停止、任务却自己又起来了」的防线
  it('USER_STOPPED 不可重启', () => {
    expect(isRestartable('USER_STOPPED')).toBe(false)
  })

  it('不进旧枚举的派生视图——旧枚举里从来没有它们', () => {
    const derived = buildLegacyExitCodeEnum()
    for (const code of SYNTHESIZED) {
      expect(derived[code]).toBeUndefined()
    }
    // 视图仍是 7 名 + 7 码
    expect(Object.keys(derived).length).toBe(Object.keys(EXPECTED_LEGACY).length * 2)
  })

  it('不进「不重启的旧数字码」集合', () => {
    expect(getNoAutoRestartLegacyExitCodes().sort((a, b) => a - b)).toEqual([82, 85, 86])
  })
})

describe('熔断相关 — USER_REFUSED_CONTINUE', () => {
  const r = EXIT_REASON.USER_REFUSED_CONTINUE

  it('restartable === false — 熔断后拒绝继续不会再自动拉起来', () => {
    expect(r.restartable).toBe(false)
    expect(isRestartable('USER_REFUSED_CONTINUE')).toBe(false)
  })

  it('没有 legacyExitCode — 守护进程合成，不是任务产生的退出码', () => {
    expect('legacyExitCode' in r).toBe(false)
    expect(r.legacyExitCode).toBeUndefined()
    expect(toLegacyExitCode('USER_REFUSED_CONTINUE')).toBeUndefined()
  })

  it('不进旧枚举、不进「不重启数字码」集合', () => {
    expect(buildLegacyExitCodeEnum()['USER_REFUSED_CONTINUE']).toBeUndefined()
    expect(getNoAutoRestartLegacyExitCodes()).not.toContain(expect.anything())
    expect(buildLegacyExitCodeEnum()).not.toContain('USER_REFUSED_CONTINUE')
  })

  it('resolveExitReason 不会自然产出它——它是熔断状态机的结论', () => {
    // resolveExitReason 的四条路：用户停止 > 任务上报 > 旧数字码 > 崩溃兜底
    // 没有一条会走到 USER_REFUSED_CONTINUE；它只能由熔断状态机显式调用写入
    expect(resolveExitReason({ taskId: 't', exitCode: null, wasStoppedByUser: false, report: null }).code).not.toBe('USER_REFUSED_CONTINUE')
  })
})

describe('包的形态约束', () => {
  it('注册表被冻结，运行期不可篡改', () => {
    expect(Object.isFrozen(EXIT_REASON)).toBe(true)
    expect(Object.isFrozen(EXIT_REASON.NORMAL)).toBe(true)
  })
})
