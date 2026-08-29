import fs from 'node:fs'
import path from 'node:path'
import type { DaemonLockFileContent } from './lock-file.js'
import { isProcessAlive, readProcessStartTime } from './process-identity.js'

/**
 * 单例仲裁。
 *
 * 同一运行时目录下至多一个守护进程实例。仲裁基于锁文件的**原子创建**
 * （`fs.open(path, 'wx')`），而**不是**「端口能不能绑上」——后者在两个方向上都
 * 不成立：端口可能被无关进程占着（假阳性），实例也可能还没绑到端口（假阴性），
 * 在部分平台上 TIME_WAIT 让情况更糟。
 */

/** 进程启动时刻与锁文件写入时刻的允许偏差：`ps` 的分辨率只到秒。 */
const START_TIME_TOLERANCE_MS = 5_000

export type ExistingLockVerdict =
  /** 记录的实例确实在服务 —— 复用它 */
  | { kind: 'alive' }
  /** 陈旧锁：进程已不在，或进程号被复用 —— 可以接管 */
  | { kind: 'stale'; reason: 'process-gone' | 'pid-reused' }
  /** 进程还在、身份也对，但不响应探活 —— 不接管，避免出现两个守护进程 */
  | { kind: 'unresponsive'; pid: number }

export interface ClassifyDeps {
  /** 探活：能连上并确认是守护进程则为 true */
  probe: (lock: DaemonLockFileContent) => boolean | Promise<boolean>
  isAlive?: (pid: number) => boolean
  readStartTime?: (pid: number) => number | null
}

/**
 * 判定一个已存在的锁文件意味着什么。
 *
 * 最容易被忽略的是最后一种：**探活失败但进程号仍存在**。天真的实现会认为
 * 「进程还在，我不能启动」，于是在进程号被复用时永久卡死。
 */
export async function classifyExistingLock(
  lock: DaemonLockFileContent,
  deps: ClassifyDeps
): Promise<ExistingLockVerdict> {
  const isAlive = deps.isAlive ?? isProcessAlive
  const readStartTime = deps.readStartTime ?? readProcessStartTime

  if (await deps.probe(lock)) {
    return { kind: 'alive' }
  }

  if (!Number.isFinite(lock.pid) || !isAlive(lock.pid)) {
    return { kind: 'stale', reason: 'process-gone' }
  }

  // 进程号还在，但它是不是当初写锁的那个进程？
  const startedAt = readStartTime(lock.pid)
  if (startedAt !== null && startedAt > lock.startedAt + START_TIME_TOLERANCE_MS) {
    // 它比锁文件还年轻 —— 不可能是写锁的那个，只能是进程号被复用了
    return { kind: 'stale', reason: 'pid-reused' }
  }

  // 身份对得上却不响应：宁可不启动，也不要同时跑两个守护进程
  return { kind: 'unresponsive', pid: lock.pid }
}

export type AcquireOutcome =
  | { outcome: 'acquired'; release: () => void }
  | { outcome: 'reuse'; lock: DaemonLockFileContent }
  | { outcome: 'giveup'; reason: string }

export interface AcquireOptions {
  lockFilePath: string
  probe: (lock: DaemonLockFileContent) => boolean | Promise<boolean>
  /** 陈旧锁接管的重试上限。超过即放弃并明确报错，而不是无限重试。 */
  maxRetries?: number
  /** 退避时长生成器。默认带随机抖动——多个实例同时发现陈旧锁会一起冲去接管，不退避就是惊群。 */
  backoffMs?: (attempt: number) => number
  sleep?: (ms: number) => Promise<void>
  isAlive?: (pid: number) => boolean
  readStartTime?: (pid: number) => number | null
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const defaultBackoff = (attempt: number) => 50 * (attempt + 1) + Math.floor(Math.random() * 100)

/**
 * 抢锁。四种情形：
 *  1. 原子创建成功 → 本实例提供服务；
 *  2. 已存在且对方在服务 → 复用它，本实例退出；
 *  3. 已存在但是陈旧锁 → 删除后带随机退避重试（有上限）；
 *  4. 已存在、进程也在、身份也对但不响应 → 放弃并明确报错。
 */
export async function acquireSingletonLock(options: AcquireOptions): Promise<AcquireOutcome> {
  const {
    lockFilePath,
    probe,
    maxRetries = 3,
    backoffMs = defaultBackoff,
    sleep = defaultSleep,
    isAlive,
    readStartTime
  } = options

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
    try {
      // 'wx' 是原子的：文件已存在即失败，不会两个实例都以为自己拿到了
      const fd = fs.openSync(lockFilePath, 'wx', 0o600)
      fs.closeSync(fd)
      return {
        outcome: 'acquired',
        release: () => {
          try {
            fs.unlinkSync(lockFilePath)
          } catch {
            // 已被清理
          }
        }
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') {
        return { outcome: 'giveup', reason: `无法创建锁文件：${(err as Error).message}` }
      }
    }

    let lock: DaemonLockFileContent | null = null
    try {
      lock = JSON.parse(fs.readFileSync(lockFilePath, 'utf-8')) as DaemonLockFileContent
    } catch {
      lock = null
    }

    if (!lock || typeof lock.pid !== 'number') {
      // 内容还没写完（另一实例刚原子创建、尚未落内容），或已损坏。退避后再看。
      await sleep(backoffMs(attempt))
      continue
    }

    const verdict = await classifyExistingLock(lock, { probe, isAlive, readStartTime })
    if (verdict.kind === 'alive') {
      return { outcome: 'reuse', lock }
    }
    if (verdict.kind === 'unresponsive') {
      return {
        outcome: 'giveup',
        reason:
          `锁文件指向的进程 ${verdict.pid} 仍存在且身份核验通过，但不响应探活。` +
          `为避免同时运行两个守护进程，本次不启动。`
      }
    }

    // 陈旧锁：删掉重试。退避带随机抖动——多个实例同时发现会一起冲来接管。
    try {
      fs.unlinkSync(lockFilePath)
    } catch {
      // 已被别人清掉，正好
    }
    await sleep(backoffMs(attempt))
  }

  return {
    outcome: 'giveup',
    reason: `连续 ${maxRetries + 1} 次未能取得锁（陈旧锁反复出现），放弃启动`
  }
}
