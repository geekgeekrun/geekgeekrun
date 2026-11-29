import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpException } from '@nestjs/common'
import { TasksController } from './tasks.controller.js'

// 数据层只验证「有没有建运行记录 / 失败时是否照常启动」，不连真库。
const mocks = vi.hoisted(() => ({
  getDataSource: vi.fn(),
  saveAndGetCurrentRunRecord: vi.fn()
}))

vi.mock('../data/data-source.js', () => ({ getDataSource: mocks.getDataSource }))
vi.mock('../data/queries.js', () => ({
  saveAndGetCurrentRunRecord: mocks.saveAndGetCurrentRunRecord
}))

const savedEnv = { ...process.env }

function makeTaskManager(existing: unknown = null) {
  return {
    getTask: vi.fn(() => existing),
    startTask: vi.fn(async (req: { workerId: string }) => ({
      success: true,
      workerId: req.workerId,
      taskId: 'task-x'
    })),
    requestSageTimeSkip: vi.fn(() => false),
    consumeSageTimeSkipRequest: vi.fn(() => false),
    getSageTimeState: vi.fn(() => null)
  }
}

function controllerWith(taskManager: ReturnType<typeof makeTaskManager>) {
  // 直接实例化：本用例不涉及 Nest 容器/依赖注入
  return new TasksController(taskManager as never)
}

beforeEach(() => {
  mocks.getDataSource.mockReset().mockResolvedValue({})
  mocks.saveAndGetCurrentRunRecord.mockReset().mockResolvedValue({ id: 42 })
  process.env.GEEKGEEKRUN_UI_ENTRY_ARGS = '[]'
  process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND = '/fake/electron'
})

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key]
  }
  Object.assign(process.env, savedEnv)
})

describe('TasksController.startKnownTask', () => {
  it('新任务先建运行记录，并把 --run-record-id 拼进参数（与界面链路一致）', async () => {
    const taskManager = makeTaskManager()
    const controller = controllerWith(taskManager)

    await controller.startKnownTask({ workerId: 'geekAutoStartWithBossMain' })

    expect(mocks.saveAndGetCurrentRunRecord).toHaveBeenCalledTimes(1)
    expect(taskManager.startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        workerId: 'geekAutoStartWithBossMain',
        args: ['--mode=geekAutoStartWithBossMain', '--run-record-id=42']
      })
    )
  })

  it('任务已在运行时不再新建运行记录（避免 Agent 每次 start_task 都留空记录）', async () => {
    const taskManager = makeTaskManager({ workerId: 'geekAutoStartWithBossMain' })
    const controller = controllerWith(taskManager)

    const result = await controller.startKnownTask({ workerId: 'geekAutoStartWithBossMain' })

    expect(mocks.saveAndGetCurrentRunRecord).not.toHaveBeenCalled()
    expect(taskManager.startTask).toHaveBeenCalledWith(
      expect.objectContaining({ args: ['--mode=geekAutoStartWithBossMain'] })
    )
    expect(result).toMatchObject({ success: true })
  })

  it('建记录失败不阻断启动：参数退回 --run-record-id=0', async () => {
    mocks.saveAndGetCurrentRunRecord.mockRejectedValue(new Error('db locked'))
    const taskManager = makeTaskManager()
    const controller = controllerWith(taskManager)

    await controller.startKnownTask({ workerId: 'readNoReplyAutoReminderMain' })

    expect(taskManager.startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        args: ['--mode=readNoReplyAutoReminderMain', '--run-record-id=0']
      })
    )
  })

  it('记录 id 非法（0/NaN）时按 0 处理', async () => {
    mocks.saveAndGetCurrentRunRecord.mockResolvedValue({ id: 0 })
    const taskManager = makeTaskManager()
    const controller = controllerWith(taskManager)

    await controller.startKnownTask({ workerId: 'geekAutoStartWithBossMain' })

    expect(taskManager.startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        args: ['--mode=geekAutoStartWithBossMain', '--run-record-id=0']
      })
    )
  })

  it('白名单之外的 worker 仍被拒绝（400）', async () => {
    const controller = controllerWith(makeTaskManager())

    await expect(
      controller.startKnownTask({ workerId: 'launchBossSite' })
    ).rejects.toBeInstanceOf(HttpException)
    await expect(
      controller.startKnownTask({ workerId: 'launchBossSite' })
    ).rejects.toMatchObject({ status: 400 })
  })

  it('守护进程不是由界面拉起时返回 409，而不是派生一个没有 app 的 Electron', async () => {
    delete process.env.GEEKGEEKRUN_UI_ENTRY_ARGS
    const controller = controllerWith(makeTaskManager())

    await expect(
      controller.startKnownTask({ workerId: 'geekAutoStartWithBossMain' })
    ).rejects.toMatchObject({ status: 409 })
  })
})

describe('TasksController 摸鱼模式「立即结束」', () => {
  it('worker 存在时转发请求', () => {
    const taskManager = makeTaskManager()
    taskManager.requestSageTimeSkip.mockReturnValue(true)
    const controller = controllerWith(taskManager)

    expect(controller.requestSageTimeSkip('geekAutoStartWithBossMain')).toEqual({ ok: true })
    expect(taskManager.requestSageTimeSkip).toHaveBeenCalledWith('geekAutoStartWithBossMain')
  })

  it('worker 不存在时返回 404，而不是假装成功', () => {
    const controller = controllerWith(makeTaskManager())

    expect(() => controller.requestSageTimeSkip('nobody')).toThrow(HttpException)
    try {
      controller.requestSageTimeSkip('nobody')
    } catch (err) {
      expect((err as HttpException).getStatus()).toBe(404)
    }
  })

  it('worker 轮询跳过标记', () => {
    const taskManager = makeTaskManager()
    taskManager.consumeSageTimeSkipRequest.mockReturnValue(true)
    const controller = controllerWith(taskManager)

    expect(controller.consumeSageTimeSkip('geekAutoStartWithBossMain')).toEqual({
      skipRequested: true
    })
  })
})

describe('TasksController 摸鱼状态取回', () => {
  it('worker 可取回最近一次摸鱼快照', () => {
    const taskManager = makeTaskManager()
    const state = { phase: 'counting', recordedOpCount: 3 }
    taskManager.getSageTimeState.mockReturnValue(state)
    const controller = controllerWith(taskManager)

    expect(controller.getSageTimeState('geekAutoStartWithBossMain')).toEqual({ state })
    expect(taskManager.getSageTimeState).toHaveBeenCalledWith('geekAutoStartWithBossMain')
  })

  it('没有快照时返回 null（新一次运行）', () => {
    const controller = controllerWith(makeTaskManager())
    expect(controller.getSageTimeState('w')).toEqual({ state: null })
  })
})
