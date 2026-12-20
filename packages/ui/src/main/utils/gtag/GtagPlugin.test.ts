import { beforeEach, describe, expect, it, vi } from 'vitest'

const gtag = vi.hoisted(() => vi.fn())
vi.mock('./index', () => ({ default: gtag }))

import GtagPlugin from './GtagPlugin'

function makeHooks() {
  const handlers: Record<string, (...args: any[]) => void> = {}
  const hook = (key: string) => ({
    tap: (_name: string, fn: (...args: any[]) => void) => {
      handlers[key] = fn
    }
  })
  return {
    handlers,
    hooks: {
      newChatStartup: hook('newChatStartup'),
      jobMarkedAsNotSuit: hook('jobMarkedAsNotSuit'),
      noPositionFoundForCurrentJob: hook('noPositionFoundForCurrentJob'),
      noPositionFoundAfterTraverseAllJob: hook('noPositionFoundAfterTraverseAllJob'),
      encounterEmptyRecommendJobList: hook('encounterEmptyRecommendJobList'),
      sageTimeEnter: hook('sageTimeEnter'),
      sageTimeExit: hook('sageTimeExit')
    }
  }
}

beforeEach(() => {
  gtag.mockClear()
})

describe('GtagPlugin 求职平台埋点参数', () => {
  it('new_chat_startup 携带 recruitPlatform=boss', () => {
    const { hooks, handlers } = makeHooks()
    new GtagPlugin().apply(hooks)
    handlers.newChatStartup(
      { jobInfo: { encryptId: 'job-1' } },
      { chatStartupFrom: 1, jobSource: 2 }
    )
    expect(gtag).toHaveBeenCalledWith('new_chat_startup', {
      chatStartupFrom: 1,
      encryptJobId: 'job-1',
      jobSource: 2,
      recruitPlatform: 'boss'
    })
  })

  it('job_marked_as_not_suit 携带 recruitPlatform=boss', () => {
    const { hooks, handlers } = makeHooks()
    new GtagPlugin().apply(hooks)
    handlers.jobMarkedAsNotSuit(
      { jobInfo: { encryptId: 'job-2' }, bossInfo: { activeTimeDesc: '刚刚活跃' } },
      { markFrom: 1, markOp: 2, markReason: 6, jobSource: 1 }
    )
    expect(gtag).toHaveBeenCalledWith('job_marked_as_not_suit', {
      markFrom: 1,
      markOp: 2,
      markReason: 6,
      bossActiveTimeDesc: '刚刚活跃',
      encryptJobId: 'job-2',
      jobSource: 1,
      recruitPlatform: 'boss'
    })
  })
})
