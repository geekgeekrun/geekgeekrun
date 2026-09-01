import { spawn } from 'child_process'
import {
  ensureStorageFileExist,
  writeStorageFile,
  readStorageFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { randomUUID } from 'node:crypto'
import { connectToDaemon } from './connect-to-daemon'
import { getReLaunchEntryArgs } from '../../utils/relaunch-args'
import { readDaemonEndpoint } from '../../features/daemon-endpoint'

export async function ensureIpcPipeName({ isReset } = {}) {
  if (isReset) {
    await writeStorageFile('ipc-pipe-name', '', { isJson: false })
  }
  let ipcPipeName = readStorageFile('ipc-pipe-name', { isJson: false })
  if (!ipcPipeName) {
    ipcPipeName = `geekgeekrun-d_${randomUUID()}`
    ensureStorageFileExist()
    await writeStorageFile('ipc-pipe-name', ipcPipeName, { isJson: false })
  }
  process.env.GEEKGEEKRUND_PIPE_NAME = ipcPipeName
  return ipcPipeName
}

/**
 * 轮询 /healthz 直到守护进程就绪，或超时。
 *
 * 替代旧 fd 3 上 `DAEMON_READY` 的做法：P8 删除旧 JSONL 协议后，daemon 的
 * 就绪判定与「已在运行」的判定统一到 /healthz——daemon 单例仲裁也用同一个。
 *
 * 总时限 10s，指数退避从 100ms 起。
 */
async function waitForDaemonReady(timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let delay = 100
  while (Date.now() < deadline) {
    const endpoint = readDaemonEndpoint()
    if (endpoint) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 800)
        try {
          const res = await fetch(`${endpoint.endpoint}/healthz`, {
            signal: controller.signal
          })
          if (res.ok) {
            return
          }
        } finally {
          clearTimeout(timer)
        }
      } catch {
        // 锁文件存在但 daemon 还没起来（刚写完锁），继续等
      }
    }
    await new Promise((r) => setTimeout(r, delay))
    delay = Math.min(delay * 2, 1_000)
  }
  throw new Error('等待守护进程就绪超时')
}

export async function launchDaemon() {
  let daemonProcess: ReturnType<typeof spawn> | null = null
  async function startDaemon() {
    console.log('启动守护进程...')
    daemonProcess = spawn(
      process.argv[0],
      [...getReLaunchEntryArgs(), `--mode=launchDaemon`],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
        env: {
          ...process.env
        }
      }
    )

    daemonProcess.stdout?.on('data', (data) => {
      console.log(`守护进程输出: ${data}`)
    })

    daemonProcess.stderr?.on('data', (data) => {
      console.error(`守护进程错误: ${data}`)
    })

    // P8：不再等 fd3 的 DAEMON_READY，改等 /healthz 轮询
    await waitForDaemonReady()
  }
  await ensureIpcPipeName()
  try {
    await connectToDaemon()
  } catch (err) {
    let isDaemonLaunched = false
    console.log('cannot connect to daemon, try to launch it', err)
    // 启动守护进程
    try {
      await startDaemon()
      isDaemonLaunched = true
    } catch (err) {
      console.log('cannot launch to daemon, try to change port', err)
      daemonProcess?.kill('SIGKILL')
      await ensureIpcPipeName({ isReset: true })
      try {
        await startDaemon()
        isDaemonLaunched = true
      } catch (err) {
        console.log('cannot launch to daemon, try to change port failed', err)
      }
    }
    if (isDaemonLaunched) {
      await connectToDaemon()
    }
  }
}
