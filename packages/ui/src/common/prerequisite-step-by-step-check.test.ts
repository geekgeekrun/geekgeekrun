import { describe, it, expect } from 'vitest'
import { getAutoStartChatSteps } from './prerequisite-step-by-step-check'

describe('common/prerequisite-step-by-step-check', () => {
  it('返回 5 个步骤，顺序与 id 稳定', () => {
    const steps = getAutoStartChatSteps()
    expect(steps.map((s) => s.id)).toEqual([
      'worker-launch',
      'puppeteer-executable-check',
      'browser-init-test',
      'basic-cookie-check',
      'login-status-check'
    ])
  })

  it('每个步骤含非空 describe', () => {
    for (const step of getAutoStartChatSteps()) {
      expect(typeof step.describe).toBe('string')
      expect(step.describe.length).toBeGreaterThan(0)
    }
  })

  it('每次调用返回全新数组（工厂函数，非共享引用）', () => {
    expect(getAutoStartChatSteps()).not.toBe(getAutoStartChatSteps())
    expect(getAutoStartChatSteps()).toEqual(getAutoStartChatSteps())
  })
})
