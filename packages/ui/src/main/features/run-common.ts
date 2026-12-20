import { daemonEE, sendToDaemon } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import { ensureDaemonReady } from '../flow/OPEN_SETTING_WINDOW/launch-daemon'
import { readDaemonEndpoint } from './daemon-endpoint'
import { createDaemonClient } from '@geekgeekrun/client-sdk'
import { getReLaunchEntryArgs } from '../utils/relaunch-args'
import minimist from 'minimist'

const GET_STATUS_TIMEOUT_MS = 10_000
const CREATE_RUN_RECORD_TIMEOUT_MS = 10_000
const START_WORKER_TIMEOUT_MS = 30_000

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

export async function runCommon({
  mode,
  extraEnv = {},
  createRunRecord = true,
  beforeStart
}: {
  mode: string
  extraEnv?: Record<string, string>
  createRunRecord?: boolean
  /**
   * 已确认没有同名 worker、即将启动时调用。
   * 模拟运行用它在启动前写运行快照并置预览为运行态；已存在 worker 时不会调用，
   * 避免覆盖正在跑的实例。
   */
  beforeStart?: () => void | Promise<void>
}) {
  // 守护进程可能已被强杀 / 崩溃（锁文件仍指向旧端口）。启动任务前先探活并重连，
  // 否则 get-status / start-worker 都会打到死端口上，界面表现为「点了没反应」。
  await ensureDaemonReady()
  // 此处原有一次 `user-process-register`（→ POST /api/sessions）。该端点在守护进程
  // 侧**不存在**（SessionsController 只有 @Get()），恒 404；而它带 needCallback: true，
  // 于是 sendToDaemon 抛错、后面的 start-worker 根本执行不到——点「运行」什么也不会发生。
  // 会话身份改由 WS 建连时下发的 session-established 承担，这里无需再注册。
  const taskList = (
    await sendToDaemon(
      {
        type: 'get-status'
      },
      {
        needCallback: true,
        timeout: GET_STATUS_TIMEOUT_MS
      }
    )
  )?.workers
  const runningTask = taskList?.find((it) => it.workerId === mode)
  if (runningTask) {
    const commandlineArgs = minimist(runningTask.args ?? [])
    const runRecordId = Number(commandlineArgs['run-record-id'])
    console.log('任务已在运行中')
    return {
      runRecordId,
      isAlreadyRunning: true
    }
  }
  await beforeStart?.()
  // 创建运行记录改走守护进程 HTTP（P4 3.4）：此前这条唯一的写入跟着旧
  // worker_threads 读通道走，它是删除旧通道前最后一个消费方。
  const endpoint = readDaemonEndpoint()
  const currentRunRecord =
    createRunRecord && endpoint
      ? await withTimeout(
          createDaemonClient({
            endpoint: endpoint.endpoint,
            token: endpoint.token
          }).createRunRecord<{
            id?: number
          }>(),
          CREATE_RUN_RECORD_TIMEOUT_MS,
          '创建运行记录超时，请检查守护进程是否正常'
        )
      : undefined
  // 不再注入 GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE：是否重启已由**退出原因**决定。
  // 守护进程侧的兼容解析也已删除（该变量现已无任何读写方）。
  const subProcessEnv = { ...process.env, ...extraEnv }
  const args = [
    ...getReLaunchEntryArgs(),
    `--mode=${mode}`,
    `--run-record-id=${currentRunRecord?.id || 0}`
  ]
  await sendToDaemon(
    {
      type: 'start-worker',
      workerId: mode,
      command: process.argv[0],
      args,
      env: subProcessEnv
    },
    {
      needCallback: true,
      timeout: START_WORKER_TIMEOUT_MS
    }
  )
  daemonEE.on('message', (message) => {
    if (message.type === 'worker-exited') {
      if (
        message.workerId === mode &&
        !message.restarting &&
        globalThis.GEEKGEEKRUN_PROCESS_ROLE !== 'ui'
      ) {
        process.exit(0)
      }
    }
  })
  return {
    runRecordId: currentRunRecord?.id
  }
}
