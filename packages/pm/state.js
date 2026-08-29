/**
 * 守护进程的运行态 —— 两扇门共同的依赖。
 *
 * 这些集合此前是 `daemon.js` 的模块内局部变量、没有导出，因此新的 HTTP/WS 服务端
 * 在物理上就够不到它们（P1 刻意保持了这个状态，隔离靠「够不到」而不是靠自觉）。
 *
 * P2 要让两扇门管同一批任务，第一步就是把它们提出来。**本文件是纯搬运**：集合的
 * 类型、初值与语义与提取前逐字节一致，`daemon.js` 只是改为从这里读写。
 *
 * 各集合的含义（沿用提取前的注释）：
 *  - workers              workerId -> { process, status, restartCount, socket,
 *                         latestScreenshot, latestScreenshotAt, ... }
 *  - userProcessClients   GUI 客户端连接集合
 *  - stoppedWorkers       被用户主动停止的 workerId 集合，用于防止竞态条件
 *  - pidToProcessInfoMap  pid -> workerInfo，worker exit 时反查用
 *  - socketToWorkerIdSetMap  socket -> 它发起过 start-worker 的 workerId 集合；
 *                         连接断开时据此停掉其名下任务（owner 模型的雏形）
 */
const workers = new Map()
const userProcessClients = new Set()
const stoppedWorkers = new Set()
const pidToProcessInfoMap = new Map()
const socketToWorkerIdSetMap = new WeakMap()

module.exports = {
  workers,
  userProcessClients,
  stoppedWorkers,
  pidToProcessInfoMap,
  socketToWorkerIdSetMap
}
