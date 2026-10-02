import { describe, it, expect } from 'vitest'
import {
  classifyLaunchError,
  alreadyRunningMessage,
  CORRUPT_RUNTIME_MARKER
} from './launch-feedback'

describe('classifyLaunchError', () => {
  it('识别「核心组件损坏」并给出对应文案', () => {
    const r = classifyLaunchError(new Error(`Error invoking remote method: ${CORRUPT_RUNTIME_MARKER}`))
    expect(r.isCorrupt).toBe(true)
    expect(r.message).toContain('核心组件损坏')
  })

  it('普通 Error 带出原始信息', () => {
    expect(classifyLaunchError(new Error('守护进程不可达')).message).toBe('启动失败：守护进程不可达')
  })

  it('字符串拒绝值也能带出来', () => {
    expect(classifyLaunchError('spawn ENOENT').message).toBe('启动失败：spawn ENOENT')
  })

  it('对象拒绝值序列化后带出来', () => {
    expect(classifyLaunchError({ code: 'EPERM' }).message).toContain('EPERM')
  })

  it.each([null, undefined, new Error('')])(
    '**拿不到信息时也要说点什么**（%s）——空文案等于没说，正是此前静默失败的样子',
    (bad) => {
      expect(classifyLaunchError(bad).message).toBe('启动失败：未知错误')
    }
  )

  it('循环引用不会把判定本身搞崩', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(() => classifyLaunchError(cyclic)).not.toThrow()
    expect(classifyLaunchError(cyclic).isCorrupt).toBe(false)
  })
})

describe('alreadyRunningMessage', () => {
  it('说清三件事：没启动、下面是旧任务、要重来得先结束', () => {
    const m = alreadyRunningMessage('求职')
    expect(m).toContain('求职')
    expect(m).toContain('未重新启动')
    expect(m).toContain('结束任务')
  })
})
