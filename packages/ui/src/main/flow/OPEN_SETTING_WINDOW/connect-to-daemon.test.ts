import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { connectToDaemon, closeDaemonClient } from './connect-to-daemon'

/**
 * 启动阶段的崩溃回归：锁文件存在但端口已死（守护进程被强杀 / 崩溃）。
 *
 * `connectToDaemon` 的 ws 'error' 回调原本无条件 `daemonEE.emit('error')`；
 * 启动时主窗口还没创建、没有 'error' 监听者，EventEmitter 会把这次 emit 直接
 * 抛成未捕获异常，界面进程以 exit code 7 退出，`launchDaemon` 的拉起兜底
 * 根本执行不到。这里用真实锁文件 + 已关闭的端口复现，要求只 reject。
 */

let runtimeDir: string
let prevRuntimeDir: string | undefined

beforeEach(() => {
  prevRuntimeDir = process.env[RUNTIME_DIR_ENV_KEY]
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-connect-daemon-'))
  process.env[RUNTIME_DIR_ENV_KEY] = runtimeDir
})

afterEach(() => {
  closeDaemonClient()
  if (prevRuntimeDir === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prevRuntimeDir
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('无法分配测试端口')))
        return
      }
      server.close(() => resolve(address.port))
    })
  })
}

function writeLock(port: number) {
  const dir = path.join(runtimeDir, 'run')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'daemon.lock'),
    JSON.stringify({ pid: 999999, port, token: 'test-token-123456' })
  )
}

describe('connectToDaemon 的错误路径', () => {
  it('锁文件指向已退出的实例时只 reject，不让 error 事件打崩进程', async () => {
    const port = await getFreePort()
    writeLock(port)

    await expect(connectToDaemon()).rejects.toThrow()
  })
})
