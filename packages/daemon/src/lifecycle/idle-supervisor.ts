/**
 * 空转退出。
 *
 * 守护进程此前没有任何自行退出的逻辑——被拉起后即使一个任务都没有、一个客户端
 * 都没连，它也会一直挂着。首次启动时用户未同意协议、界面直接退出的那条路径尤其
 * 明显：守护进程已被拉起，却永远等不到任何人连上来。
 */

export interface IdleCounts {
  sessions: number
  tasks: number
  schedules: number
}

/**
 * 三项全空才算空转。
 *
 * 配置了定时任务则**永不**空转退出——它必须活着才能在预定时刻拉起任务。
 */
export function isIdle(counts: IdleCounts): boolean {
  return counts.sessions === 0 && counts.tasks === 0 && counts.schedules === 0
}

export interface IdleSupervisorOptions {
  getCounts: () => IdleCounts
  onExit: (reason: string) => void
  /** 启动宽限期：拉起方需要时间连上来 */
  startupGraceMs?: number
  /** 空闲宽限期：用户关掉窗口后可能马上又开一个 */
  idleGraceMs?: number
  /** 判定轮询间隔 */
  tickMs?: number
  /** 显式常驻（开发 / 服务化） */
  keepAlive?: boolean
}

/**
 * 两级宽限期的取值。
 *
 * 这两个数不是拍脑袋定的，也不是随便可以调小的：
 *
 * - **启动 10s**：拉起方（界面进程）从被 spawn 到连上守护进程，实测在这台机器上
 *   是 2–4 秒（Electron 冷启动 + 首窗）。10s 留了一倍以上余量给慢机器与首次启动
 *   （首启还要过协议门槛）。调小到接近实测值，慢机器上就会出现「守护进程刚起来
 *   就自杀、界面随即连不上」。
 * - **空闲 30s**：给「关掉窗口又马上开一个」留出余地。调小的代价是用户的每一次
 *   短暂关闭都要付出一次完整冷启动；调大的代价只是守护进程多挂一会儿，因此宁可
 *   偏大。
 *
 * 端到端实测：关掉界面到守护进程进程计数归零，约 42 秒（10 + 30 + 判定轮询与
 * 进程退出的余量），见 `e2e/daemon-lifecycle.spec.ts`。
 */
export const GRACE_STARTUP_MS = 10_000
export const GRACE_IDLE_MS = 30_000
/** 判定轮询间隔。1s 足够——空闲宽限期以数十秒计，再密只是空转。 */
const DEFAULT_TICK_MS = 1_000

/**
 * 两级宽限期解决的是**两个不同的问题**，不能合并成一个：
 *
 *  - **启动宽限期**：拉起方还没来得及连上来。没有它，守护进程每次被拉起都会在
 *    毫秒级判定空转并自杀，功能直接归零。
 *  - **空闲宽限期**：用户关掉窗口后马上又开一个。没有它，每一次短暂关闭都要付出
 *    一次完整的冷启动。
 *
 * 两者时长量级不同、触发条件不同，合并会让其中一个场景必然受损。
 *
 * 空闲计时**必须可取消**：期间任何新连接都撤销本次退出，而不是「等这轮计时结束
 * 再重新判断」——后者会让一个刚连上来的会话在一秒后被连坐杀掉。
 */
export class IdleSupervisor {
  readonly #options: Required<Omit<IdleSupervisorOptions, 'getCounts' | 'onExit'>> &
    Pick<IdleSupervisorOptions, 'getCounts' | 'onExit'>
  #startedAt = 0
  #idleSince: number | null = null
  #timer: ReturnType<typeof setInterval> | null = null
  #exited = false

  constructor(options: IdleSupervisorOptions) {
    this.#options = {
      startupGraceMs: GRACE_STARTUP_MS,
      idleGraceMs: GRACE_IDLE_MS,
      tickMs: DEFAULT_TICK_MS,
      keepAlive: false,
      ...options
    }
  }

  start(now = Date.now()): void {
    if (this.#options.keepAlive) {
      return
    }
    this.#startedAt = now
    this.#timer = setInterval(() => this.tick(), this.#options.tickMs)
    this.#timer.unref?.()
  }

  stop(): void {
    if (this.#timer) {
      clearInterval(this.#timer)
      this.#timer = null
    }
  }

  /** 当前是否正在倒计时（供诊断与测试断言）。 */
  get isCountingDown(): boolean {
    return this.#idleSince !== null
  }

  tick(now = Date.now()): void {
    if (this.#exited || this.#options.keepAlive) {
      return
    }
    // 启动宽限期内一概不判
    if (now - this.#startedAt < this.#options.startupGraceMs) {
      return
    }

    if (!isIdle(this.#options.getCounts())) {
      // 任何一项非空即撤销本次退出计时
      this.#idleSince = null
      return
    }

    if (this.#idleSince === null) {
      this.#idleSince = now
      return
    }
    if (now - this.#idleSince >= this.#options.idleGraceMs) {
      this.#exited = true
      this.stop()
      this.#options.onExit('IDLE')
    }
  }
}
