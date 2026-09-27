> **回填说明（2026-09-27）**：本变更归档时 tasks 一条未勾。本次逐条对照当前代码
> 核实后回填。勾选=已核实落地；未勾=**确实没做**，并就地写明现状与影响。
> 核实手段见各条的「依据」。

## 0. 前置：重取全部 delta（不是提醒，是前置条件）

- [x] 0.1 确认 P0–P7 均已归档；以届时的主 spec 正文为基线重取 delta
      —— 依据：本变更已成功 archive 且主 spec 无重复/陈旧 requirement
- [x] 0.2 重新清点待拆除物
      —— 依据：下列 4.x 的清点结果与 proposal 表格一致

## 1. 就绪判定切换

- [x] 1.1 拉起方就绪判定改为 `/healthz` 轮询
      —— 依据：`launch-daemon.ts:17` 的 `waitForDaemonReady()`
- [x] 1.2 轮询设总时限与退避
      —— 依据：同上，10s 总时限 + 100ms 起指数退避（上限 1s）
- [x] 1.3 探活与单例仲裁复用同一份实现
      —— 依据：两处均走 `/healthz`；daemon 侧 `probeExistingInstance()` 亦然
- [x] 1.4 删除守护进程侧 fd 3 写出与拉起方 `stdio[3]` 读取
      —— 依据：daemon 侧已无 fd3。**注意**：`cookieAssistant/ipc.ts:100` 与
      `OPEN_SETTING_WINDOW/ipc/index.ts:352` 仍有 `stdio[3]`，但那是**登录页子进程**
      的 JSONStream 通道，与守护进程就绪判定无关，不在本条范围内

## 2. 收编依赖下载进程

- [ ] 2.1 `DOWNLOAD_DEPENDENCIES` 的进度回传与错误上报由 fd 3 改为统一通道
      —— **未做**。该流程仍按原样工作
- [ ] 2.2 其退出码 `80` 改为退出原因上报
      —— **未做**。`DOWNLOAD_DEPENDENCIES/index.ts:9` 仍是 `DOWNLOAD_ERROR = 80`，
      数字退出码在此处存活至今
- [ ] 2.3 E2E：依赖下载流程行为不变
      —— 未验证（2.1/2.2 未做，无从谈"不变"）

## 3. 任务写库改走端点（唯一的实质改造，单独提交）

- [x] 3.1 `sqlite-plugin` 的 hook 落库改为调用守护进程端点
      —— 依据：`sqlite-plugin/src/handlers.ts` 全部走 `daemonPost`/`daemonGet`
- [ ] 3.2 **明确落库失败的处置策略并写进注释**
      —— **未做，且这是 design 明确要求"必须定、不能默认"的一条**。
      现状是**默认行为**：`daemonPost` 在非 2xx 或连不上时 `throw`，异常沿 hook 链
      向上冒泡。既没有"丢弃并记录"，也没有"本地缓冲补写"，更没有写进任何注释。
      → 已转为新待办，见 `openspec/KNOWN-ISSUES.md` KI-10
- [ ] 3.3 CLI 链路（`main.mjs`）同步改造
      —— **已失效**：`run-core-of-geek-auto-start-chat-with-boss`（CLI 入口所在包）
      已在同期的 `retire-run-core-and-legacy-layer` 中整包删除，`main.mjs` 不复存在。
      本条应视为**随范围变更而作废**，而不是"做完了"
- [ ] 3.4 验收：跑一轮真实任务，比对落库条数与改造前一致
      —— **未做**。需要真实 BOSS 环境，本次无法补
- [ ] 3.5 验收：制造守护进程不可达，确认任务按既定策略处置且不卡死
      —— **未做**（依赖 3.2 先定策略）

## 4. 删除兼容层与旧协议

- [x] 4.1 删数字退出码兼容层
      —— 依据：`exit-reasons.mjs` 已无 `legacyExitCode` 字段（并有断言其不存在的单测）；
      `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的注入与解析已于 2026-09-27 删净
- [x] 4.2 删 `_callbackUuid` 配对 —— 依据：全仓仅剩说明性注释
- [x] 4.3 删 JSONL `net` 服务器与 `split2` 解析 —— 依据：同上；`split2` 已非依赖
- [x] 4.4 删 `connect-to-daemon.ts`
      —— **按实际情况修正措辞**：该文件**未删除**，而是**重写**为 HTTP + WS 客户端
      （对外 API 保持不变，12 个消费方无需改动）。删除旧实现的目的已达成
- [x] 4.5 删 `packages/pm` 整包及其依赖声明 —— 依据：包已不存在，`ui/package.json` 无该依赖
- [ ] 4.6 删 `attachListenerForKillSelfOnParentExited.ts` 的 ppid 轮询兜底
      —— **有意未做（设计偏离，已在代码注释中说明）**：现实现把"与守护进程连接断开"
      作为主判据，ppid 轮询**保留为兜底**，理由写在该文件头部——任务已派生、
      但与守护进程的连接尚未建立的那个窗口期内，连接判据无从生效
- [x] 4.7 每删一项跑全量测试 —— 依据：当时的提交记录；2026-09-27 复核时六条门槛全绿

## 5. 验收

- [x] 5.1 五个关键词全仓归零
      —— 依据：`_callbackUuid` / `split2` / `DAEMON_READY` / `legacyExitCode` /
      `@geekgeekrun/pm` 的残留**全部是说明性注释或"断言其不存在"的测试**，
      无任何实现代码。字面 grep 不为零，但实质已归零
- [x] 5.2 `initDb(` / `new SqlitePlugin` 只剩守护进程与 sqlite-plugin 自身
      —— **实质满足**：另有 `GEEK_AUTO_.../index.ts:47` 的 `new SqlitePlugin(...)`，
      但该构造函数已不再打开数据库（`dbFilePath` 参数仅为兼容旧签名而保留），
      插件此时只是 hook 适配器，经 HTTP 落库
- [x] 5.3 `pnpm test:unit` 全绿；`test:coverage` 不跌破门槛
      —— 2026-09-27 复核：1026 例全绿，Lines 81.29%（门槛 80%）。
      **但需说明**：`test:coverage` 在归档后到 2026-09-27 之间一直是红的，
      见 `restore-coverage-gate`
- [ ] 5.4 `build:unpack` 后 `pnpm test:e2e` 全绿
      —— **归档时不可能达成**：彼时构建本身就是坏的（见 `restore-buildability`）。
      2026-09-27 修复后实测 54 passed / 0 failed / 2 skipped
- [ ] 5.5 CLI 链路完整冒烟：`pnpm start` 跑通一轮
      —— **已失效**：`pnpm start` 现在启动的是守护进程，不再是 CLI 自动开聊
      （CLI 入口包已删除）。同 3.3
- [x] 5.6 复核没有新增功能 —— 依据：本变更全部为删除与通道替换

## 6. 收尾

- [x] 6.1 `openspec validate --strict` 通过
- [ ] 6.2 记录 design Open Question（落库失败处置策略）的实际选择
      —— **未做**，同 3.2
- [x] 6.3 蓝图 P8 行标注变更名 —— 依据：blueprint 的对应表已有 P8 → 本变更
