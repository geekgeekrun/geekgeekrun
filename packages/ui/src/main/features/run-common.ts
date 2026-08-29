import { getNoAutoRestartLegacyExitCodes } from '@geekgeekrun/protocol/exit-reasons.mjs'
import { daemonEE, sendToDaemon } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import { saveAndGetCurrentRunRecord } from '../flow/OPEN_SETTING_WINDOW/utils/db'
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
  const currentRunRecord = (await saveAndGetCurrentRunRecord())?.data
  const subProcessEnv = {
    ...process.env,
    // 由退出原因注册表按 restartable === false 派生，不再手写列举。
    // 守护进程侧的 noAutoRestartExitCodeSet 初始已含 0，故派生结果不含 0。
    // 集合内容为 {82, 85, 86}，与迁移前一致；顺序不构成契约（守护侧解析成 Set）。
    GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE: getNoAutoRestartLegacyExitCodes().join(',')
  }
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
