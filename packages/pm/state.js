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
 *  - ownership            owner -> 其名下 taskId 集合（取代此前的
 *                         socketToWorkerIdSetMap：owner 有了名字，也有了
 *                         「常驻」这个例外，归属的是这一次运行而非这一类任务）
 *  - stoppedTaskIds       针对**某一次运行**的停止意图（taskId）。与
 *                         stoppedWorkers 分工：后者只用于「停止先于启动到达」
 *                         的抢跑竞态，按 workerId 记。
 *  - exitReports          taskId -> 任务上报的退出原因。由新通道的 HTTP 端点写入
 *                         （经 LAUNCH_DAEMON 注入的记录器），由本文件的 exit
 *                         处理器读取。任务退出后即摘除。
 */
const { OwnershipRegistry } = require('./task-model.js')

const workers = new Map()
const userProcessClients = new Set()
const stoppedWorkers = new Set()
const pidToProcessInfoMap = new Map()
const ownership = new OwnershipRegistry()
const stoppedTaskIds = new Set()
const exitReports = new Map()

module.exports = {
  workers,
  userProcessClients,
  stoppedWorkers,
  pidToProcessInfoMap,
  ownership,
  stoppedTaskIds,
  exitReports
}
