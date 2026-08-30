import { daemonEE, sendToDaemon } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import { readDaemonEndpoint } from './daemon-endpoint'
import { createDaemonClient } from '@geekgeekrun/client-sdk'
import { getReLaunchEntryArgs } from '../utils/relaunch-args'
import minimist from 'minimist'

export async function runCommon({ mode }) {
  await sendToDaemon(
    {
      type: 'user-process-register'
    },
    {
      needCallback: true
    }
  )
  const taskList = (
    await sendToDaemon(
      {
        type: 'get-status'
      },
      {
        needCallback: true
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
  // 创建运行记录改走守护进程 HTTP（P4 3.4）：此前这条唯一的写入跟着旧
  // worker_threads 读通道走，它是删除旧通道前最后一个消费方。
  const endpoint = readDaemonEndpoint()
  const currentRunRecord = endpoint
    ? await createDaemonClient({ endpoint: endpoint.endpoint, token: endpoint.token }).createRunRecord<{
        id?: number
      }>()
    : undefined
  // 不再注入 GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE：是否重启已由**退出原因**决定。
  // 守护进程侧对该变量的解析保留为兼容路径（外部若仍注入，语义不变），随 P8 一并删除。
  const subProcessEnv = { ...process.env }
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
      needCallback: true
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
