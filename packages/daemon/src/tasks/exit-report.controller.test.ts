import { describe, it, expect, beforeEach } from 'vitest'
import { ExitReportController } from './exit-report.controller.js'
import { exitReports, workers } from '../shared/state.js'

/**
 * 退出原因上报的受理规则。
 *
 * **首次上报为准**：一个任务从被要求退出到真正退出，中间可能有两方先后给出结论——
 * 守护进程自己（如判定失去响应而回收，先写下 `TASK_UNRESPONSIVE`），
 * 以及任务进程（被终止时上报「被外部终止」）。后者是前者的**后果**，不是原因。
 * 若后到的覆盖先到的，守护进程的结论就会被任务一句「我被终止了」抹掉。
 */

const TASK_ID = 'task-under-test#1'
const controller = new ExitReportController()

beforeEach(() => {
  exitReports.clear()
  workers.clear()
  workers.set('w', { taskId: TASK_ID } as never)
})

describe('ExitReportController', () => {
  it('受理一条上报并记下', () => {
    const r = controller.report(TASK_ID, { code: 'LOGIN_STATUS_INVALID', message: 'm' })
    expect(r).toEqual({ accepted: true, restartable: false })
    expect(exitReports.get(TASK_ID)).toMatchObject({ code: 'LOGIN_STATUS_INVALID', message: 'm' })
  })

  it('**已有结论时，后到的上报不覆盖**——守护进程写下的 TASK_UNRESPONSIVE 不能被任务抹掉', () => {
    exitReports.set(TASK_ID, { code: 'TASK_UNRESPONSIVE', message: '失去响应', at: 1 })

    const r = controller.report(TASK_ID, { code: 'TERMINATED_EXTERNALLY' })

    expect(exitReports.get(TASK_ID)?.code).toBe('TASK_UNRESPONSIVE')
    // 仍然确认受理——任务要靠确认才知道可以退出；回给它的是**生效**结论的可重启性
    expect(r).toEqual({ accepted: true, restartable: true })
  })

  it('已有「不可重启」的结论时，回给任务的是生效结论的可重启性，而不是它自己上报的', () => {
    exitReports.set(TASK_ID, { code: 'LOGIN_STATUS_INVALID', at: 1 })
    const r = controller.report(TASK_ID, { code: 'TERMINATED_EXTERNALLY' })
    expect(r.restartable).toBe(false)
    expect(exitReports.get(TASK_ID)?.code).toBe('LOGIN_STATUS_INVALID')
  })

  it('缺 code → 拒绝', () => {
    expect(() => controller.report(TASK_ID, {})).toThrow(/EXIT_REPORT_CODE_REQUIRED/)
  })

  it('不是当前实例的 taskId → 拒绝（用户停止时任务已从表里摘除，它的上报会走到这里）', () => {
    expect(() => controller.report('someone-else#9', { code: 'TERMINATED_EXTERNALLY' })).toThrow(
      /UNKNOWN_TASK/
    )
  })
})
