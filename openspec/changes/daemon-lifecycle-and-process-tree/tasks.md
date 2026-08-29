## 1. 状态提取（纯搬运，行为不变）

- [x] 1.1 把 `workers` / `userProcessClients` / `stoppedWorkers` / `pidToProcessInfoMap` / `socketToWorkerIdSetMap` 从 `packages/pm/daemon.js` 的模块局部变量提取为一份两扇门共同依赖的状态模块；`daemon.js` 改为读写该模块
- [x] 1.2 `packages/pm/daemon.test.js` **一字未改地通过**（5/5）——搬运未改变行为
- [x] 1.3 全量 `pnpm test:unit`（83 文件 / 718 用例）与 `pnpm test:e2e`（43/43）均绿，确认本步骤零行为变更

## 2. Session / Task / Owner 模型

- [x] 2.1 双身份落地：`taskId`（uuid，每次运行）写进 workerInfo 并随 `start-worker` 响应回传；`workerId` 继续作为幂等键与线协议标识，**线协议一字未改**
- [x] 2.2 owner 三态（`session:<id>` / `schedule:<id>` / `detached`）；`start-worker` 可带 `owner`，缺省为发起方所在会话（一条连接即一个会话，socket → sessionId 由 WeakMap 维护）
- [x] 2.3 `socketToWorkerIdSetMap` 整体换成 `OwnershipRegistry`；连接 `close` 时 `takeAllOwnedBy(会话 owner)` 并逐个停止，`detached` 不在其中
- [x] 2.4 单测 21 条（`task-model.test.js`）：身份唯一性、owner 往返、**无法识别的 owner 一律按 detached 处理**（宁可多活着也不误杀）、归属登记/摘除/取空、detached 不进任何 owner 名下
- [x] 2.5 集成测试：同 `singletonKey` 重复启动返回既有 `taskId` 且 `pid` 不变
- [x] 2.6 集成测试：会话断开回收其名下 task，同时存在的 `detached` task 存活
- [x] 2.7 集成测试：停止后立刻以同一 key 再启动，新实例真的起来了。**实施中发现一个既有隐患**：exit 处理器无条件 `workers.delete(workerId)`，会让旧实例的退出把新实例从表里抹掉（界面表现为「进程在跑但显示没在跑」）；已加实例归属判定

## 3. 进程组清理

- [x] 3.1 `spawnInOwnGroup`：POSIX 下 `detached: true` 自成进程组；`killTree` 用 `process.kill(-pgid, ...)` 一次带走整组
- [x] 3.2 派生后校验 pgid 与守护进程自身不同，不同才允许组终止。**Node 没有 `getpgid`**（只有 `getgid`，那是用户组），改用 `ps -o pgid=` 问系统（design 实施调整 1）
- [x] 3.3 Windows 走 `taskkill /PID <pid> /T /F`。**Job Object 暂缓**——它需要原生绑定，与「守护进程不依赖原生模块」冲突；它覆盖不到的那一格（守护进程突然消失）目前在两个平台上都由失联自杀兜底（design 实施调整 2）
- [x] 3.4 `stopWithEscalation`：先 SIGTERM，`STOP_GRACE_MS`（8s）后仍在则强杀整组；任务自己先退出时取消定时器（避免到点去杀一个已被复用的 pid）
- [x] 3.5 守护进程注入 `GEEKGEEKRUND_TASK_ID`；浏览器的临时 `--user-data-dir` 嵌入它；`killProcessesMatching(taskId)` 在升级强杀后再扫一遍。已确认该目录本就是每次新建的临时目录，加标记不影响任何持久化资料（design 实施调整 3）
- [x] 3.6 判据改为「与守护进程的连接断开即自杀」（`daemonEE` 的 `close`），**保留** ppid 轮询作兜底；退出前经 `onBeforeExit` 关闭本任务派生的浏览器，两个 worker 调用点均已接线
- [x] 3.7 集成测试：傀儡任务派生孙子，`stop` 后父与孙子都消失
- [x] 3.8 集成测试：`SIGKILL` 守护进程后，遵守契约的任务及其孙子一并消失
- [x] 3.9 单测（真实进程）：吃掉 SIGTERM 的傀儡在宽限期后被整组强杀，孙子一并消失；宽限期内确实还活着（证明是「先礼」）
- [x] 3.10 集成测试：反复启停 3 轮，每轮父与孙子都归零——残留一旦存在就会随轮次单调累积

## 4. 空转退出

- [x] 4.1 `isIdle()` 纯函数 + `readScheduleCount()`（读 `config/schedules.json`，**只读不执行**；不存在/读不动/格式不对一律视为没有——判「没有」最多让守护进程早退一次，判「有」则是它永远不退，正是本变更要消灭的现状）
- [x] 4.2 `IdleSupervisor` 两级宽限期（启动 10s / 空闲 30s），空闲计时**可被任何新连接撤销**，且撤销后重新从头计时而非接着上次进度
- [x] 4.3 `--keep-alive` 显式常驻，经 `LAUNCH_DAEMON.ts` 从 argv 读取
- [x] 4.4 WS 心跳改为**收回应才算活着**：一轮没等到 pong 即判死、断开并摘除会话。心跳在这里不只是保活——「有没有会话」决定守护进程要不要退，一条僵尸连接就能让它永远不退
- [x] 4.5 单测：空转判定 8 种组合矩阵，只有全零判退出
- [x] 4.6 单测：启动宽限期内全空也不退；过期后才开始倒计时
- [x] 4.7 单测：倒计时途中新会话接入即撤销；再次断开后重新从头计时（若接着上次进度会提前退出）
- [x] 4.8 单测：`schedules > 0` 时判定恒为 false
- [x] 4.9 集成测试（真实服务）：无人连接 → 宽限期后判定退出且锁文件被清理；有会话/有旧通道任务时不退，撤走后才退；`--keep-alive` 永不退；僵尸连接被心跳判死后不再算作会话

## 5. 单例仲裁

- [x] 5.1 `acquireSingletonLock()`：`fs.open(path,'wx')` 原子创建，四种情形各自处置；**不拿端口当锁**——端口在两个方向上都不成立（被无关进程占着是假阳性，实例还没绑上是假阴性）
- [x] 5.2 探活成功 → 返回 `reuse` 并带回既有实例的 port 与 token；`LAUNCH_DAEMON.ts` 据此 `app.exit(0)`。探活用免令牌的 `/healthz`，且**要求返回的 pid 与锁文件一致**——端口对上还不够，一个恰好占着同端口的无关服务不能把我们挡在门外
- [x] 5.3 陈旧锁删除后**带随机退避**重试，上限 3 次；超限则放弃并明确报错，不无限重试
- [x] 5.4 探活失败但 pid 存在 → 读该进程的启动时刻交叉核验：比锁文件年轻即判定进程号复用、可接管；对得上则判为「在但不响应」，**不接管**（宁可不启动，也不要同时跑两个守护进程）；读不到启动时刻时保守按仍在运行对待
- [x] 5.5 单测 15 条：四种判定 + 抢锁/复用/接管/放弃/重试上限/内容尚未写完时退避重试/退避带抖动/0600 权限
- [x] 5.6 集成测试：三个真实进程同时抢同一个锁 → 恰好 1 个在服务、另 2 个以 0 退出，且三者看到同一个端口
- [x] 5.7 集成测试：`SIGKILL` 上一个实例（来不及删锁）后立刻重启 → 新实例判定陈旧锁并成功接管

## 6. UI 侧单例与 argv 转发

- [x] 6.1 `openSettingWindow()` 补上 `second-instance` 监听并清掉那句 `// TODO: singleton lock`。`requestSingleInstanceLock()` 本就会把第二实例的 argv 送过来——此前首实例**根本没监听**，参数就此丢失
- [x] 6.2 新增 `features/second-instance.ts`：解析 argv 里的 `--mode`（与 `main/index.ts` 同一套开发/生产切分规则），有 mode 且调用方认就交给它，否则聚焦既有窗口。`openMode` 留给 P5 接
- [x] 6.3 由 `second-instance.test.ts` 的 8 条单测覆盖分发逻辑；**E2E 版本被刻意去掉**——手工用打包产物验证过第二实例确实以 0 退出，但同一逻辑放在 Playwright `_electron.launch` 起的首实例旁边时第二实例反而拿到了锁。差异出在 Playwright 怎么拉起 Electron，与本变更无关。与其留一条会误导人的用例，不如留给 P5——那时 `--mode` 真的会打开一个可断言的窗口

## 7. E2E 与验收

- [x] 7.1 新增 `countProcessesByRuntimeDir()`（只数不杀），新用例**先只关应用进程、不调 `closeApp`**（它会兜底清扫），在任何清扫之前数进程——这才是「守护进程真的自己走了」的证据
- [x] 7.2 E2E：关掉应用后守护进程在宽限期内自行退出、进程计数归零，无需外部清扫（用生产取值 10s+30s，实测 42s 通过）
- [x] 7.3 E2E：任务运行中直接关掉界面（不点「结束任务」、不做兜底清扫）→ Chromium 随任务一并退出。这是 owner 不变式的端到端验证
- [x] 7.4 E2E：首启未同意协议、界面自己退出后，被它拉起的守护进程同样自行退出（实测 42s 通过）
- [x] 7.5 全量 E2E **46/46 通过**（原 43 条 + 本组新增 3 条），跑完 0 残留进程

## 8. Windows 专项（⏳ 待办 —— 本机是 macOS，做不了，**未验证**）

> **状态：整组未做。** 下列每一条都必须在 Windows 上实跑并把结果贴回本文件。
> 在此之前本变更**不具备合并条件**——POSIX 上全绿不构成 Windows 上成立的证据，
> 而进程清理恰恰是两个平台实现完全不同的那一块。
>
> 仓库的主开发平台是 Windows，所以这不是一个可以长期挂着的待办。

- [ ] 8.1 在 Windows 上实跑 3.7 / 3.8 / 3.9 / 3.10 四条进程树用例，并记录实跑结果。**注**：Job Object 已按 design 实施调整 2 暂缓，Windows 的整树终止走 `taskkill /PID <pid> /T /F`，故这里验的是该分支而非 Job Object
- [ ] 8.2 在 Windows 上验证「守护进程被强杀后任务与后代一并消失」——这一格 `taskkill` 覆盖不到（没人来执行它），靠的是任务的失联自杀，必须在 Windows 上单独确认
- [ ] 8.3 在 Windows 上跑一遍全量 E2E，确认进程清理与 macOS 结论一致
- [ ] 8.4 若任一条在 Windows 上不成立，**不得合并**——POSIX 通过不构成 Windows 通过的证据

## 9. 收尾

- [x] 9.1 `openspec validate daemon-lifecycle-and-process-tree --strict` 通过
- [x] 9.2 三个时间常量的取值依据已写进各自的注释（启动 10s：界面连上来实测 2–4 秒，留一倍余量；空闲 30s：端到端实测归零约 42 秒；停止 8s：实测**从未被用到**，兜的是任务卡死或浏览器关不掉）；design 的 Open Question 相应定案
- [x] 9.3 蓝图已标注 P2 对应的变更名与当前进度，并记下「每归档一个阶段、后续阶段的 delta 就可能失效」这条规律
