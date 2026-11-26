/**
 * 把 `IdleTracker` 接到 worker 的 hooks 上。
 *
 * 抽成独立函数是为了可测：worker 的入口会 import Electron，单测没法直接加载它；
 * 而「哪个钩子算产出、整轮结束怎么返回等待时长、提示走哪个钩子」这三条接线
 * 恰恰是最容易在重构里被改错的部分。
 */
import { IdleTracker } from './idle-tracker'

/** 只约束本函数用到的四个钩子，避免把整个 hooks 形状搬进来 */
export interface IdleTrackingHooks {
  newChatStartup: { tap: (name: string, fn: () => void) => unknown }
  jobMarkedAsNotSuit: { tap: (name: string, fn: () => void) => unknown }
  traversalCompleted: { tap: (name: string, fn: () => number | undefined) => unknown }
  idleDetected: { call: (message: string) => unknown }
}

export function registerIdleTracking(
  hooks: IdleTrackingHooks,
  tracker: IdleTracker = new IdleTracker()
): IdleTracker {
  hooks.newChatStartup.tap('IdleTracker', () => {
    tracker.onAction()
  })
  hooks.jobMarkedAsNotSuit.tap('IdleTracker', () => {
    tracker.onAction()
  })
  hooks.traversalCompleted.tap('IdleTracker', () => {
    const outcome = tracker.onTraversalComplete()
    if (outcome.notice) hooks.idleDetected.call(outcome.notice)
    return outcome.delayMs
  })
  return tracker
}
