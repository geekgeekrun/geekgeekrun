import { describe, expect, it } from 'vitest'
import { classifyRunEnd } from './task-manager.service.js'
import { classifyError } from '@geekgeekrun/utils/analytics/error-classify.mjs'

describe('classifyRunEnd', () => {
  it('按退出原因映射运行状态', () => {
    expect(
      classifyRunEnd({
        code: 0,
        reasonCode: 'NORMAL',
        restartable: false,
        isStopped: false,
        shouldRestart: false
      })
    ).toBe('completed')
    expect(
      classifyRunEnd({
        code: 1,
        reasonCode: 'USER_STOPPED',
        restartable: false,
        isStopped: true,
        shouldRestart: false
      })
    ).toBe('stopped')
    expect(
      classifyRunEnd({
        code: 1,
        reasonCode: 'UNKNOWN',
        restartable: true,
        isStopped: false,
        shouldRestart: true
      })
    ).toBe('restarting')
    expect(
      classifyRunEnd({
        code: null,
        reasonCode: 'UNKNOWN',
        restartable: true,
        isStopped: false,
        shouldRestart: false
      })
    ).toBe('crashed')
    expect(
      classifyRunEnd({
        code: 2,
        reasonCode: 'RESTART_LIMIT_EXCEEDED',
        restartable: false,
        isStopped: false,
        shouldRestart: false
      })
    ).toBe('failed')
  })

  it('worker 异常可归类为错误码', () => {
    expect(classifyError('signal SIGKILL')).toBe('unknown')
    expect(classifyError('exit 1 LLM_UNAVAILABLE')).toBe('llm_request')
  })
})
