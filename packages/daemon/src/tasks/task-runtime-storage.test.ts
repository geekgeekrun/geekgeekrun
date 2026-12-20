import { describe, it, expect, beforeEach, vi } from 'vitest'
import { TaskManagerService, type WorkerInfo } from './task-manager.service.js'
import { EXIT_REASON } from '@geekgeekrun/protocol/exit-reasons.mjs'
import * as shared from '../shared/state.js'

/**
 * 任务运行态快照（`runtimeStorage.stepStatusMapByStepId`）。
 *
 * 这条链路此前**整条是死的**：字段在 `startTask` 里初始化成 `{}` 后从没被写过，
 * 而且不在 `listTasks()` 的投影里。后果不是「少了个字段」，是界面重新挂载后
 * **恢复不出任务进度**——对话框不再出现（恢复不出 runRecordId）、
 * 步骤永远停在全是待办（应用不出状态），而任务其实还在跑。
 *
 * 2026-10-02 用户实际撞到：休眠后 worker 卡住但没退出，界面切换回来已空白，
 * 再点开始求职时任务仍在运行，于是什么也没启动、画面停在第一步。
 */

const workers = (shared as unknown as { workers: Map<string, WorkerInfo> }).workers

function seedWorker(workerId: string): WorkerInfo {
  const info = {
    // exitCode 非 null ⇒ killTree 是 noop。绝不能让单测对本机上的真实 pid 发信号
    process: { pid: 4242, exitCode: 0 },
    status: 'running',
    startTime: Date.now(),
    restartCount: 0,
    runtimeStorage: { stepStatusMapByStepId: {} },
    lastHeartbeatAt: Date.now(),
    command: '/bin/true',
    args: [`--mode=${workerId}`, '--run-record-id=77'],
    workerId,
    taskId: `${workerId}#1`,
    owner: 'detached',
    persistent: false
  } as unknown as WorkerInfo
  workers.set(workerId, info)
  return info
}

let svc: TaskManagerService

beforeEach(() => {
  workers.clear()
  svc = new TaskManagerService()
  svc.setBroadcast(vi.fn())
})

const stepMsg = (id: string, status: string) => ({
  type: 'prerequisite-step-by-step-check',
  step: { id, status },
  runRecordId: 77
})

describe('relayGuiMessage 记录前置检查的步骤状态', () => {
  it('把步骤状态连同 runRecordId 记进运行态快照', () => {
    const info = seedWorker('geekAutoStartWithBossMain')

    expect(svc.relayGuiMessage('geekAutoStartWithBossMain', stepMsg('worker-launch', 'fulfilled'))).toBe(true)

    expect(info.runtimeStorage.stepStatusMapByStepId['worker-launch']).toEqual({
      step: { id: 'worker-launch', status: 'fulfilled' },
      runRecordId: 77
    })
  })

  it('后到的同一步骤覆盖先前的状态', () => {
    const info = seedWorker('w')
    svc.relayGuiMessage('w', stepMsg('basic-cookie-check', 'pending'))
    svc.relayGuiMessage('w', stepMsg('basic-cookie-check', 'rejected'))
    expect(
      (info.runtimeStorage.stepStatusMapByStepId['basic-cookie-check'] as { step: { status: string } }).step.status
    ).toBe('rejected')
  })

  it('其余 GUI 消息原样转发、不记录', () => {
    const info = seedWorker('w')
    svc.relayGuiMessage('w', { type: 'something-else', step: { id: 'x', status: 'fulfilled' } })
    expect(info.runtimeStorage.stepStatusMapByStepId).toEqual({})
  })

  it.each([null, undefined, 'a string', 42, { type: 'prerequisite-step-by-step-check' }])(
    '畸形消息 %s 不写入也不抛错',
    (bad) => {
      const info = seedWorker('w')
      expect(() => svc.relayGuiMessage('w', bad)).not.toThrow()
      expect(info.runtimeStorage.stepStatusMapByStepId).toEqual({})
    }
  )

  it('worker 不存在时不接受消息', () => {
    expect(svc.relayGuiMessage('nobody', stepMsg('worker-launch', 'fulfilled'))).toBe(false)
  })
})

describe('状态投影带上运行态快照', () => {
  it('**listTasks 暴露 runtimeStorage**——界面靠它恢复进度', () => {
    seedWorker('w')
    svc.relayGuiMessage('w', stepMsg('worker-launch', 'fulfilled'))

    const item = svc.listTasks().find((it) => it.workerId === 'w')
    expect(item?.runtimeStorage?.stepStatusMapByStepId).toMatchObject({
      'worker-launch': { runRecordId: 77 }
    })
  })

  it('getTask 同样暴露', () => {
    seedWorker('w')
    svc.relayGuiMessage('w', stepMsg('login-status-check', 'pending'))
    expect(svc.getTask('w')?.runtimeStorage.stepStatusMapByStepId).toHaveProperty('login-status-check')
  })

  it('界面据此能取回 runRecordId（重新挂载后恢复对话框的依据）', () => {
    seedWorker('w')
    svc.relayGuiMessage('w', stepMsg('worker-launch', 'fulfilled'))
    const map = svc.getTask('w')!.runtimeStorage.stepStatusMapByStepId
    // 与渲染层 onMounted 的取法一致：Object.values(map)[0]?.runRecordId
    expect((Object.values(map)[0] as { runRecordId: number }).runRecordId).toBe(77)
  })
})


/**
 * 摸鱼模式状态：界面据此展示「还剩多少次请求 / 倒计时」，并支持「立即结束」。
 */
describe('摸鱼模式状态与立即结束', () => {
  const sageMsg = (state: Record<string, unknown>) => ({ type: 'sage-time-state', state })

  it('把摸鱼状态记进运行态快照，界面重新挂载后能恢复', () => {
    const info = seedWorker('w')
    const state = {
      enabled: true,
      opTimes: 100,
      pauseMinute: 15,
      recordedOpCount: 101,
      totalEnabledTimes: 1,
      phase: 'saging',
      pauseMs: 900_000,
      sageTimeEndAt: 123_456
    }
    svc.relayGuiMessage('w', sageMsg(state))

    expect(info.runtimeStorage.sageTime).toEqual(state)
    expect(svc.getTask('w')?.runtimeStorage.sageTime).toEqual(state)
    expect(svc.listTasks().find((it) => it.workerId === 'w')?.runtimeStorage.sageTime).toEqual(state)
  })

  it('getSageTimeState 返回最近一次快照；没有时返回 null', () => {
    seedWorker('w')
    expect(svc.getSageTimeState('w')).toBeNull()

    const state = { enabled: true, phase: 'counting', recordedOpCount: 3 }
    svc.relayGuiMessage('w', sageMsg(state))
    expect(svc.getSageTimeState('w')).toEqual(state)
    expect(svc.getSageTimeState('nobody')).toBeNull()
  })

  it('「立即结束」请求读取即清除', () => {
    seedWorker('w')
    expect(svc.requestSageTimeSkip('w')).toBe(true)
    expect(svc.consumeSageTimeSkipRequest('w')).toBe(true)
    expect(svc.consumeSageTimeSkipRequest('w')).toBe(false)
  })

  it('新的摸鱼状态到达时，上一轮遗留的请求作废', () => {
    seedWorker('w')
    expect(svc.requestSageTimeSkip('w')).toBe(true)
    svc.relayGuiMessage('w', sageMsg({ enabled: true, phase: 'saging' }))
    expect(svc.consumeSageTimeSkipRequest('w')).toBe(false)
  })

  it('对不存在的 worker：请求与消费都返回 false，不抛错', () => {
    expect(svc.requestSageTimeSkip('nobody')).toBe(false)
    expect(svc.consumeSageTimeSkipRequest('nobody')).toBe(false)
  })

  it('畸形/无关消息不会写入摸鱼状态', () => {
    const info = seedWorker('w')
    svc.relayGuiMessage('w', { type: 'sage-time-state' })
    svc.relayGuiMessage('w', { type: 'sage-time-state', state: 'bad' })
    svc.relayGuiMessage('w', { type: 'something-else', state: { enabled: true } })
    expect(info.runtimeStorage.sageTime).toBeUndefined()
  })
})

/**
 * 任务存活判定（KI-23）。守护进程此前没有任何存活性判定——进程还在就一直算 running，
 * 于是休眠后卡死的 worker 长期占住任务名。
 */
describe('心跳与失能回收', () => {
  it('记录心跳刷新基线', () => {
    const info = seedWorker('w')
    info.lastHeartbeatAt = 0
    expect(svc.recordHeartbeat('w')).toBe(true)
    expect(info.lastHeartbeatAt).toBeGreaterThan(0)
  })

  it('对不认识的 worker 返回 false——心跳白发了要让上游知道', () => {
    expect(svc.recordHeartbeat('nobody')).toBe(false)
  })

  it('启动时以 spawn 时刻为基线，而不是 0', () => {
    const info = seedWorker('w')
    // seed 模拟 startTask 的初始化
    expect(info.lastHeartbeatAt).toBeGreaterThan(Date.now() - 5_000)
  })

  it('listLiveness 只给出判定需要的两列', () => {
    seedWorker('a')
    seedWorker('b')
    const list = svc.listLiveness()
    expect(list).toHaveLength(2)
    expect(Object.keys(list[0]).sort()).toEqual(['lastHeartbeatAt', 'workerId'])
  })

  it('**从挂起恢复时把所有基线重置到此刻**——否则休眠醒来会把好任务一起判死', () => {
    const a = seedWorker('a')
    const b = seedWorker('b')
    a.lastHeartbeatAt = 0
    b.lastHeartbeatAt = 0
    svc.resetHeartbeatBaseline()
    expect(a.lastHeartbeatAt).toBeGreaterThan(0)
    expect(b.lastHeartbeatAt).toBeGreaterThan(0)
  })

  it('回收失能任务时写下 TASK_UNRESPONSIVE 退出报告，而不是走「用户主动停止」', async () => {
    const info = seedWorker('w')
    info.lastHeartbeatAt = Date.now() - 300_000
    const exitReports = (
      shared as unknown as { exitReports: Map<string, { code: string }> }
    ).exitReports
    const stoppedTaskIds = (shared as unknown as { stoppedTaskIds: Set<string> }).stoppedTaskIds
    exitReports.clear()
    stoppedTaskIds.clear()

    expect(await svc.reclaimUnresponsiveTask('w')).toBe(true)

    expect(exitReports.get(info.taskId)?.code).toBe('TASK_UNRESPONSIVE')
    // 关键：**不能**记进 stoppedTaskIds，否则退出时会被判成 USER_STOPPED（不可重启）
    expect(stoppedTaskIds.has(info.taskId)).toBe(false)
    expect(EXIT_REASON.TASK_UNRESPONSIVE.restartable).toBe(true)
  })

  /**
   * 与 `stopTask` 相反：失能回收**不**提前摘除登记。exit 处理器靠「`workers.get(id)`
   * 是否仍是自己」判定是不是当前实例、进而决定重启——提前摘掉，这次退出就被当成
   * 旧实例的退出而不重启，可广播里的 `restarting` 却写着 true。
   * 真正「回收后会重启」由 `task-exit-restart.integration.test.ts` 用真实子进程守着。
   */
  it('回收时不提前摘除登记——交给 exit 处理器，才能走到重启', async () => {
    seedWorker('w')
    await svc.reclaimUnresponsiveTask('w')
    expect(svc.listTasks().some((it) => it.workerId === 'w')).toBe(true)
  })

  it('回收是幂等的：进程尚未退出的这段时间里，判定轮询重复命中也只回收一次', async () => {
    seedWorker('w')
    expect(await svc.reclaimUnresponsiveTask('w')).toBe(true)
    expect(await svc.reclaimUnresponsiveTask('w')).toBe(false)
  })

  it('回收不存在的任务返回 false，不抛', async () => {
    await expect(svc.reclaimUnresponsiveTask('nobody')).resolves.toBe(false)
  })
})
