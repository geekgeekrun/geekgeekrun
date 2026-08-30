## 0. 前置检查

- [x] 0.1 `migrate-read-no-reply-reminder` **仍未归档**，故本变更的 delta 以当前主 spec 为基线、无需重取。但两者改的是同一条 requirement——**后落地的那个必须 rebase**，已在此记录
- [x] 0.2 清点完毕：范围内共 **24 处**退出点（已读不回 11、自动开聊 8、CLI `main.mjs` 5），其中**携带原因的 12 处**、通用的 `exit(0)/exit(1)` 12 处。范围外的启动器、构建脚本、守护自身与 `DOWNLOAD_DEPENDENCIES` 不动

## 1. 协议侧（纯新增，无消费方）

- [x] 1.1 注册表增加 `UNREPORTED_CRASH`（可重启）与 `USER_STOPPED`（不可重启），两者**不配 `legacyExitCode`**；派生视图与 no-restart 集合按「有旧码的那些」过滤，因此 CLI/UI 枚举仍是 7 名 7 码、既有测试一字未动
- [x] 1.2 `types.d.mts` 增加 `ExitReportPayload` / `ExitReportAck` / `TaskExitedBroadcast`；`detail` 明确为**结构化对象**并写明理由（拼成字符串后界面只能原样显示，做不了分组与跳转）
- [x] 1.3 单测：两条合成原因的 `restartable`、断言无 `legacyExitCode`、不进派生视图、不进 no-restart 集合；协议包 63 条全绿

## 2. 守护侧：上报端点与合成规则

- [x] 2.1 `POST /api/tasks/:taskId/exit-report`：taskId 是否属于当前实例交由注入的记录器判断（任务表在旧通道那侧），不属于即 404；返回 `{ accepted, restartable }`
- [x] 2.2 未上报即退出 → 合成 `UNREPORTED_CRASH`，退出码放进 `detail` 便于追查
- [x] 2.3 用户主动停止的判定**排在任务上报之前**，直接复用 P2 在下发停止时打的 `stoppedTaskIds` 标记——被强杀的任务根本没机会上报
- [x] 2.4 重启判定改读退出原因；**兼容路径保留对注入码集合的尊重**（`restartable && !noAutoRestartExitCodeSet.has(code)`）——两者在自定义码上结论不同（注入 99 时旧行为不重启，而 99 反查不到原因、按默认可重启），兼容期内不该悄悄改语义
- [x] 2.5 `worker-exited` 广播带上 `taskId` 与 `reason{code,message,detail,source}`
- [x] 2.6 上报了**未登记**原因时打醒目警告（提示拼写错误会导致反复重启）。**次数上限与退避不在本变更**——已单独立项 `pause-and-confirm-on-restart-loop`，在那里连同「同因熔断 + 征询用户」一并做，半吊子的上限现在加了将来还要拆掉
- [x] 2.7 由 `exit-reason-resolver` 的 18 条单测覆盖（终态原因 → 不重启）
- [x] 2.8 同上（未登记原因 → 可重启）；端点侧另有测试验证回带的 `restartable`
- [x] 2.9 集成测试：傀儡以 1 退出且不上报 → 合成 `UNREPORTED_CRASH` 并重启
- [x] 2.10 集成测试：停止一个**吃掉 SIGTERM、最终被整组强杀**的傀儡 → 记为 `USER_STOPPED` 且不重启。这条卡的就是「点了停止又自己起来」
- [x] 2.11 集成测试：傀儡以旧码 `82` 退出且不上报 → 反查为 `LOGIN_STATUS_INVALID`、不重启

## 3. 任务侧：退出点改造

- [x] 3.1 `@geekgeekrun/utils/exit-report.mjs`：HTTP 上报 + **带超时**，超时/不可达/非 2xx 一律返回 false 且**绝不抛出**；`exitWithReason` 上报后以统一退出码结束
- [x] 3.2 已读不回 5 处携带原因的退出点改造完毕
- [x] 3.3 自动开聊 5 处改造完毕（其中 `app.exit` 那处经 `exit` 选项保留 Electron 的退出方式）
- [x] 3.4 CLI `main.mjs` 4 处改造；`daemon-main.mjs` 改读退出原因。**纯 CLI 链路没有 HTTP 服务**，故补了一条父子间的 IPC 上报通道，由父进程**显式声明**启用
- [x] 3.5 `grep` 复核：全仓已无 `exit(AUTO_CHAT_ERROR_EXIT_CODE.*)`；三处不再使用的枚举引入一并删除，typecheck 回到基线 166
- [x] 3.6 单测：守护进程迟迟不应答时按超时返回、不挂死；上报失败也照样退出

## 4. 移除注入链路

- [x] 4.1 `run-common.ts` 不再注入 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`
- [x] 4.2 `run-common.test.ts` 相应改为断言该变量**不存在**——这次是行为真的变了，与 P0 那次「解除过度约束」性质不同
- [x] 4.3 `getNoAutoRestartLegacyExitCodes()` 已无生产消费方，标记 `@deprecated` 待 P8 删除

## 5. 验收

- [x] 5.1 `pnpm test:unit` 全绿（95 文件 / 861 用例）
- [x] 5.2 E2E **46/46 通过**，跑完 0 残留；四条「停止后不自动重启」用例行为与本变更前一致
- [x] 5.3 手工验证：制造一次登录失效，确认 UI 上呈现的是**带上下文的说明**而不是一个数字。**通过**（2026-08-30，`verify-results/2026-08-30_14-51-36-p3-login-invalid/`）：破坏 cookies 触发真实登录失效，daemon 日志 `退出原因: LOGIN_STATUS_INVALID（reported），可重启=false`；UI 弹窗红色原文「登录状态无效，请重新登录 BOSS 直聘」（与注册表 message 逐字一致）；未自动重启。**前置修复**：RunningOverlay 此前只消费数字 code、丢弃 reason——UI 永远显示「程序异常退出」而无说明；已补 reason 呈现（提交 d4a0f18），另修复验收脚本的 cookies 还原未进 try/finally 的安全隐患
- [x] 5.4 CLI 判定冒烟：9 个退出码「有意退出/重启」的结论逐条与迁移前一致

## 6. 收尾

- [x] 6.1 `openspec validate report-exit-reason-over-eventhub --strict` 通过
- [x] 6.2 蓝图已标注 P3 变更名（随对照表落地）
