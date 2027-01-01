import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { DaemonLockFileContent } from './lock-file.js'

/**
 * 单例仲裁的集成验证：起真实进程来抢同一个锁。
 *
 * 并发与「硬杀后立刻重启」这两件事，只有真进程能验——单测里的假 fs 无论怎么写，
 * 都验证不了 `open(path,'wx')` 的原子性在真实文件系统上是否成立。
 */

const distEntry = pathToFileURL(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'dist',
    'index.js'
  )
).href

const children: ChildProcess[] = []
const dirs: string[] = []

/** 起一个独立进程，让它去抢指定的锁；把结果写到 stdout 的一行 JSON 里。 */
function spawnContender(lockFilePath: string): ChildProcess {
  const script = `
    import(${JSON.stringify(distEntry)}).then(async (m) => {
      const started = await m.startSingletonDaemonService({
        version: '0.0.0-test',
        lockFilePath: ${JSON.stringify(lockFilePath)},
        keepAlive: true
      })
      if (started.outcome === 'serving') {
        process.stdout.write(JSON.stringify({ outcome: 'serving', port: started.handle.port, pid: process.pid }) + '\\n')
      } else if (started.outcome === 'reuse') {
        process.stdout.write(JSON.stringify({ outcome: 'reuse', port: started.lock.port, pid: started.lock.pid }) + '\\n')
        process.exit(0)
      } else {
        process.stdout.write(JSON.stringify({ outcome: 'giveup', reason: started.reason }) + '\\n')
        process.exit(0)
      }
    }).catch((err) => {
      process.stdout.write(JSON.stringify({ outcome: 'error', reason: String(err && err.message) }) + '\\n')
      process.exit(1)
    })
  `
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  children.push(child)
  return child
}

function firstResult(child: ChildProcess): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('抢锁进程 10s 内没有给出结果')), 10_000)
    child.stdout!.on('data', (chunk) => {
      buffer += chunk.toString()
      const idx = buffer.indexOf('\n')
      if (idx >= 0) {
        clearTimeout(timer)
        resolve(JSON.parse(buffer.slice(0, idx)))
      }
    })
    child.stderr!.on('data', () => {})
  })
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitUntil(
  predicate: () => boolean,
  { timeout = 5000, interval = 50 }: { timeout?: number; interval?: number } = {}
): Promise<boolean> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (predicate()) return true
    await sleep(interval)
  }
  return predicate()
}

function tempLockPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-singleton-'))
  dirs.push(dir)
  return path.join(dir, 'run', 'daemon.lock')
}

afterEach(async () => {
  while (children.length) {
    const child = children.pop()!
    child.kill('SIGKILL')
  }
  await sleep(100)
  while (dirs.length) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true })
  }
})

describe('并发抢锁', () => {
  it('三个实例同时启动：恰好一个在服务，另两个正常退出，且三者看到同一个端口', async () => {
    const lockFilePath = tempLockPath()
    const contenders = [spawnContender(lockFilePath), spawnContender(lockFilePath), spawnContender(lockFilePath)]
    const results = await Promise.all(contenders.map(firstResult))

    const serving = results.filter((it) => it.outcome === 'serving')
    const reusing = results.filter((it) => it.outcome === 'reuse')

    expect(serving).toHaveLength(1)
    expect(reusing).toHaveLength(2)

    const servingPort = serving[0].port
    for (const it of reusing) {
      expect(it.port).toBe(servingPort)
    }

    // 复用方以 0 退出；慢 runner 上父进程观察到 exit 可能晚于固定 500ms，改为轮询等待
    const exitedToSingle = await waitUntil(
      () => contenders.filter((c) => c.exitCode === null && c.signalCode === null).length === 1,
      { timeout: 10_000, interval: 50 }
    )
    expect(exitedToSingle).toBe(true)
    const stillAlive = contenders.filter((c) => c.exitCode === null && c.signalCode === null)
    expect(stillAlive).toHaveLength(1)
  }, 30_000)
})

describe('硬杀后立刻重启', () => {
  it('上一个实例被 SIGKILL（来不及删锁），新实例判定陈旧锁并接管', async () => {
    const lockFilePath = tempLockPath()
    const first = spawnContender(lockFilePath)
    const firstResultValue = await firstResult(first)
    expect(firstResultValue.outcome).toBe('serving')

    // 强杀：锁文件留在原地
    first.kill('SIGKILL')
    await sleep(300)
    expect(fs.existsSync(lockFilePath)).toBe(true)
    const staleLock = JSON.parse(
      fs.readFileSync(lockFilePath, 'utf-8')
    ) as DaemonLockFileContent
    expect(isAlive(staleLock.pid)).toBe(false)

    const second = spawnContender(lockFilePath)
    const secondResultValue = await firstResult(second)
    expect(secondResultValue.outcome).toBe('serving')
    expect(secondResultValue.port).not.toBe(firstResultValue.port)
  }, 30_000)
})
