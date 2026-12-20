import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  TaskManagerService,
  USER_STOP_GRACE_MS,
  type WorkerInfo
} from './task-manager.service.js'
import { STOP_GRACE_MS } from '../shared/process-group.js'
import * as shared from '../shared/state.js'

/**
 * 「结束任务」的宽限期。
 *
 * 这条路径的观感全部压在一个数上：用户点完「结束任务」，界面那个转圈的按钮
 * 等的就是 worker 退出；守护进程在宽限期到点后强杀，退出事件才来。
 *
 * 曾经统一用 8 秒（`STOP_GRACE_MS`）。2026-10-24 的日志里两次停止都真实吃满了它
 * （10:23:36→10:23:44、10:37:18→10:37:26，`escalated to group`），而 worker 当时
 * 正卡在浏览器崩溃-重启循环里——所以这不是理论上的兜底，是用户实际会遇到的等待。
 *
 * 这里钉三件事：用户停止用 4 秒、到点才补刀、任务自己先退出就不补刀。
 * 失能回收（守护进程自己发起的终止）仍用 8 秒的默认值，两者刻意不同。
 */

const workers = (shared as unknown as { workers: Map<string, WorkerInfo> }).workers

/** 傀儡进程：只记录信号，不碰本机任何真实 pid */
function seedWorker(workerId: string) {
  const kill = vi.fn()
  const once = vi.fn()
  const info = {
    process: {
      pid: 4_999_999,
      exitCode: null,
      signalCode: null,
      kill,
      once
    },
    status: 'running',
    startTime: Date.now(),
    restartCount: 0,
    runtimeStorage: { stepStatusMapByStepId: {} },
    lastHeartbeatAt: Date.now(),
    command: '/bin/true',
    args: [`--mode=${workerId}`],
    workerId,
    taskId: `${workerId}#1`,
    owner: 'detached',
    persistent: false
  } as unknown as WorkerInfo
  workers.set(workerId, info)
  return { info, kill, once }
}

/** `stopWithEscalation` 注册的 'exit' 回调——任务自己退出时用它取消强杀定时器 */
function exitCallback(once: ReturnType<typeof vi.fn>) {
  const call = once.mock.calls.find(([event]) => event === 'exit')
  return call?.[1] as (() => void) | undefined
}

let svc: TaskManagerService

beforeEach(() => {
  workers.clear()
  vi.useFakeTimers()
  svc = new TaskManagerService()
  svc.setBroadcast(vi.fn())
})

afterEach(() => {
  vi.useRealTimers()
  workers.clear()
})

describe('用户主动停止的宽限期', () => {
  it('是 4 秒——比守护进程自己发起的失能回收（8 秒）短', () => {
    expect(USER_STOP_GRACE_MS).toBe(4000)
    // 意图而非具体数字：有人在等的停止，必须比没人在等的回收更急
    expect(USER_STOP_GRACE_MS).toBeLessThan(STOP_GRACE_MS)
  })

  // Windows 的 killTree 走 process.kill / taskkill，不调用 child.kill；这条只适用于 POSIX。
  it.skipIf(process.platform === 'win32')('先发 SIGTERM，4 秒内不补刀，到点才强杀', () => {
    const { kill } = seedWorker('wgrace')
    svc.stopTask('wgrace')

    expect(kill).toHaveBeenCalledWith('SIGTERM')
    expect(kill).not.toHaveBeenCalledWith('SIGKILL')

    // 差 1ms 时仍然相信任务会自己退——这正是「给它时间收尾」的含义
    vi.advanceTimersByTime(USER_STOP_GRACE_MS - 1)
    expect(kill).not.toHaveBeenCalledWith('SIGKILL')

    vi.advanceTimersByTime(1)
    expect(kill).toHaveBeenCalledWith('SIGKILL')
  })

  it('任务自己先退出时取消定时器，不会在到点后去杀一个 pid', () => {
    const { kill, once } = seedWorker('wquick')
    svc.stopTask('wquick')

    const cancel = exitCallback(once)
    expect(cancel, 'stopWithEscalation 应当挂上 exit 监听以取消强杀').toBeTypeOf('function')
    cancel!()

    vi.advanceTimersByTime(USER_STOP_GRACE_MS + 5000)
    expect(kill).not.toHaveBeenCalledWith('SIGKILL')
  })
})
