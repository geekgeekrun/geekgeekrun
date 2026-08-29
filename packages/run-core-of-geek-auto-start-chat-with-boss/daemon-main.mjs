import path from 'node:path'
import * as url from 'url'
import { sleep } from '@geekgeekrun/utils/sleep.mjs';
import childProcess from 'node:child_process';
import { normalizeRuntimeDirEnv } from '@geekgeekrun/utils/runtime-dir.mjs'
import { resolveExitReason } from '@geekgeekrun/protocol/exit-reasons.mjs'
import { IPC_EXIT_REPORT_TYPE, IPC_EXIT_REPORT_ENV } from '@geekgeekrun/utils/exit-report.mjs'

// 在 spawn 任何子进程之前归一化运行时目录，使子进程经 { ...process.env } 继承同一目录。
normalizeRuntimeDirEnv()

const rerunInterval = (() => {
  let v = Number(process.env.MAIN_BOSSGEEKGO_RERUN_INTERVAL)
  if (isNaN(v)) {
    v = 5000
  }

  return v
})()
const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
function runWithDaemon () {
  const subProcessOfCore = childProcess.spawn(
    `node`,
    [path.join(
      __dirname,
      'main.mjs'
    )],
    {
      stdio: ['inherit', 'inherit', 'inherit', 'pipe', 'ipc'],
      env: {
        ...process.env,
        MAIN_BOSSGEEKGO_RERUN_INTERVAL: rerunInterval,
        // 显式告诉子进程：退出原因走 IPC 报给我（纯 CLI 链路没有 HTTP 服务）
        [IPC_EXIT_REPORT_ENV]: '1'
      }
    }
  )

  // 纯 CLI 链路没有守护进程的 HTTP 服务，子进程经这条 IPC 上报退出原因。
  let report = null
  subProcessOfCore.on('message', (message) => {
    if (message?.type === IPC_EXIT_REPORT_TYPE) {
      report = message
    }
  })

  subProcessOfCore.once(
    'exit',
    async (exitCode) => {
      // 原因的**解读**与 UI 侧共用同一份实现，但**问的问题不同**——这是 P0 特意
      // 拆成两个判定的地方，接线时很容易又合回去：
      //
      //   CLI 问：子进程是不是**有意**退出？有意就透传，崩了才重启。
      //   UI  问：这个原因**该不该**重启？
      //
      // 因此 COOKIE_INVALID / ERR_INTERNET_DISCONNECTED / ACCESS_IS_DENIED 在 CLI 下
      // 不重启、在 UI 下会被重启。用 restartable 来判会把这个差异抹掉。
      const reason = resolveExitReason({
        exitCode,
        wasStoppedByUser: false,
        report
      })
      // 有意退出 = 上报来的，或能反查到的旧数字码；其余（未上报的崩溃）才重启
      const exitedDeliberately = reason.source === 'reported' || reason.source === 'legacy-exit-code'

      if (exitedDeliberately) {
        console.log(`[Run core daemon] Child process exited with reason ${reason.code}: ${reason.message}`)
        // 退出码只表达成败：正常结束为 0，其余为 1
        process.exit(reason.code === 'NORMAL' ? 0 : 1)
        return
      }

      console.log(`[Run core daemon] Child process exited with reason ${reason.code} (not deliberate), will restart in ${rerunInterval}ms.`)
      await sleep(rerunInterval)
      runWithDaemon()
    }
  )
}

runWithDaemon()