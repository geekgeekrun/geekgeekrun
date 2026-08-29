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

- [ ] 3.1 POSIX 分支：派生时 `detached: true` 自成进程组；停止时 `process.kill(-pgid, ...)`
- [ ] 3.2 **派生后校验 pgid 与守护进程自身不同**，不同才允许使用组终止，否则退回单进程终止 + 兜底匹配（design 风险项：否则一次组终止就是自杀）
- [ ] 3.3 Windows 分支：Job Object + `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`；退化路径 `taskkill /PID <pid> /T /F`
- [ ] 3.4 graceful → 强杀升级：先下发停止通知，`STOP_GRACE_MS` 超时后终止整组
- [ ] 3.5 第三道兜底：浏览器 `--user-data-dir` 嵌入 `taskId`，提供按此匹配定位与清理的能力
- [ ] 3.6 `attachListenerForKillSelfOnParentExited.ts`：判据改为「与 daemon 的连接断开即自杀」，**保留** ppid 轮询作兜底（design D5）；worker 自杀前关闭其浏览器
- [ ] 3.7 集成测试（傀儡 task + 孙子进程）：停止后父与孙子在 2s 内皆消失（按 pgid 查）
- [ ] 3.8 集成测试：`SIGKILL` daemon 后，全部 task 及后代在 3s 内归零
- [ ] 3.9 集成测试：傀儡故意忽略停止通知 → 超时后被整组强杀
- [ ] 3.10 集成测试：长时运行任务连续多轮重启浏览器，浏览器进程数不随轮次单调增长

## 4. 空转退出

- [ ] 4.1 实现空转判定纯函数：`sessions === 0 && tasks === 0 && schedules === 0`；`schedules` 读自 `~/.geekgeekrun/config/schedules.json`（不存在视为空，**本变更只读不执行**，design D4）
- [ ] 4.2 实现两级宽限期：`GRACE_STARTUP_MS`（10s）与 `GRACE_IDLE_MS`（30s），空闲计时**可被任何新连接取消**
- [ ] 4.3 实现 `--keep-alive` 显式常驻开关
- [ ] 4.4 WS 侧加心跳与超时——「会话还在」必须是真的还在，否则空转判定会被僵尸连接骗过（design 风险项）
- [ ] 4.5 单测（fake timers）：空转判定的 8 种组合矩阵，只有全零判退出
- [ ] 4.6 单测：启动后 9.9s 全零不退出，10.1s 后进入退出计时
- [ ] 4.7 单测：末个会话断开后第 20s 新会话接入 → 退出计时取消，40s 时仍存活
- [ ] 4.8 单测：`schedules.length > 0` 时判定恒为 false
- [ ] 4.9 集成测试：无参启动、无人连接 → 宽限期后自行退出，退出码 0，锁文件被清理

## 5. 单例仲裁

- [ ] 5.1 锁文件从 P1 的「只写不判」升级：`fs.open(path, 'wx')` 原子创建，四种情形各自的处置（design D2）
- [ ] 5.2 情形二：探活成功则复用既有实例、自身 `exit(0)`，并让拉起方拿到既有实例的地址与令牌
- [ ] 5.3 情形三：陈旧锁删除后**带随机退避**重试，上限 3 次；超限则放弃并明确报错，不无限重试
- [ ] 5.4 情形四：探活失败但 pid 存在 → 用 `startedAt` 与进程可执行名交叉核验，识别 PID 复用后接管
- [ ] 5.5 单测：陈旧锁识别——pid 不存在 ⇒ 可接管；pid 存在但 `startedAt` 不符 ⇒ 判定为 PID 复用
- [ ] 5.6 集成测试：同时 spawn 3 个 daemon → 恰好 1 个存活，另 2 个 exit 0，三者读到同一 port
- [ ] 5.7 集成测试：`SIGKILL` daemon 后立即重启 → 能接管陈旧锁并成功 listen

## 6. UI 侧单例与 argv 转发

- [ ] 6.1 `OPEN_SETTING_WINDOW/index.ts`：保留 `requestSingleInstanceLock()`，把第二实例的 `app.exit(0)` 换成经 `second-instance` 事件转发 argv 给首实例（清掉第 11 行的 `// TODO: singleton lock`）
- [ ] 6.2 首实例侧实现 argv 的接收与分发（本变更只需聚焦已有窗口；按 `--mode` 打开对应界面属 P5）
- [ ] 6.3 E2E：应用已运行时再次带参启动 → 不新增进程，原窗口获得焦点

## 7. E2E 与验收

- [ ] 7.1 **在 `globalTeardown` 之前**新增进程数归零断言——否则 teardown 会兜住残留，使清理失效也照样绿（design 风险项，本变更核心收益的可观测性所在）
- [ ] 7.2 E2E：关掉全部窗口 → 宽限期后应用相关进程计数归零，无需外部清扫
- [ ] 7.3 E2E：运行中关 UI → 任务与 Chromium 一并退出（复用 `countProcessesByExe`）
- [ ] 7.4 E2E：首启未同意协议、UI `exit(0)` 后，被它拉起的 daemon 在宽限期后自行退出
- [ ] 7.5 现有 43 条 E2E 全绿，且跑完 `globalTeardown` **扫不到任何残留进程**

## 8. Windows 专项（无法在当前开发机验证，必须另跑）

- [ ] 8.1 在 Windows 上实跑 3.7 / 3.8 / 3.9 三条集成测试的 **Job Object 分支**，并记录实跑结果
- [ ] 8.2 在 Windows 上验证 `taskkill /T /F` 退化路径在 Job Object 不可用时确实生效
- [ ] 8.3 在 Windows 上跑一遍全量 E2E，确认进程清理与 macOS 结论一致
- [ ] 8.4 若任一条在 Windows 上不成立，**不得合并**——POSIX 通过不构成 Windows 通过的证据

## 9. 收尾

- [ ] 9.1 `openspec validate daemon-lifecycle-and-process-tree --strict` 通过
- [ ] 9.2 把 design Open Questions 中的宽限期实测取值补回代码注释
- [ ] 9.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P2 行标注对应的变更名
