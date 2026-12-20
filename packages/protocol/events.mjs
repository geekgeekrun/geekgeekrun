/**
 * 守护进程消息类型常量。
 *
 * 收录的是**当前已存在且稳定**的 10 个消息 type。本阶段刻意**不改写**现有那
 * 40 余处 `type: 'xxx'` 字面量——旧 JSONL 协议将与新通道并存一段时间、最终整体
 * 移除，对注定要删的代码做全量替换收益为零、冲突面却很大。
 *
 * 这些常量的第一个消费方是新的守护服务端及其客户端。
 */

/** 客户端 -> 守护进程 */
export const CLIENT_MESSAGE = Object.freeze({
  /** 连通性探测，带回调 */
  PING: 'ping',
  /** 把自己登记为 GUI 客户端 */
  USER_PROCESS_REGISTER: 'user-process-register',
  /** worker 周期性询问自己是否应当退出（协作式退出） */
  CHECK_SHOULD_EXIT: 'check-should-exit',
  /** 启动一个 worker */
  START_WORKER: 'start-worker',
  /** 停止一个 worker */
  STOP_WORKER: 'stop-worker',
  /** 查询全部 worker 状态 */
  GET_STATUS: 'get-status',
  /** worker 转发给 GUI 的消息（含前置检查步骤状态） */
  WORKER_TO_GUI_MESSAGE: 'worker-to-gui-message',
  /** worker 推送当前页截图 */
  WORKER_SCREENSHOT: 'worker-screenshot'
})

/** 守护进程 -> 客户端（广播） */
export const DAEMON_BROADCAST = Object.freeze({
  /** worker 已退出（含是否将重启） */
  WORKER_EXITED: 'worker-exited',
  /** worker 连接已断开 */
  WORKER_DISCONNECTED: 'worker-disconnected'
})
