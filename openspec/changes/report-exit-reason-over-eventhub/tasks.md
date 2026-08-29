## 0. 前置检查

- [x] 0.1 `migrate-read-no-reply-reminder` **仍未归档**，故本变更的 delta 以当前主 spec 为基线、无需重取。但两者改的是同一条 requirement——**后落地的那个必须 rebase**，已在此记录
- [x] 0.2 清点完毕：范围内共 **24 处**退出点（已读不回 11、自动开聊 8、CLI `main.mjs` 5），其中**携带原因的 12 处**、通用的 `exit(0)/exit(1)` 12 处。范围外的启动器、构建脚本、守护自身与 `DOWNLOAD_DEPENDENCIES` 不动

## 1. 协议侧（纯新增，无消费方）

- [x] 1.1 注册表增加 `UNREPORTED_CRASH`（可重启）与 `USER_STOPPED`（不可重启），两者**不配 `legacyExitCode`**；派生视图与 no-restart 集合按「有旧码的那些」过滤，因此 CLI/UI 枚举仍是 7 名 7 码、既有测试一字未动
- [x] 1.2 `types.d.mts` 增加 `ExitReportPayload` / `ExitReportAck` / `TaskExitedBroadcast`；`detail` 明确为**结构化对象**并写明理由（拼成字符串后界面只能原样显示，做不了分组与跳转）
- [x] 1.3 单测：两条合成原因的 `restartable`、断言无 `legacyExitCode`、不进派生视图、不进 no-restart 集合；协议包 63 条全绿

## 2. 守护侧：上报端点与合成规则

- [ ] 2.1 实现 `POST /api/tasks/:id/exit-report`：校验 taskId 属于当前实例、记录原因、返回 ack
- [ ] 2.2 实现合成规则一：任务未上报即退出 → `UNREPORTED_CRASH`，判定可重启
- [ ] 2.3 实现合成规则二：**下发停止时即写入** `USER_STOPPED`，不等任务上报（design D2 第 3 条——漏了这条会表现为「点停止后任务自己又起来」）
- [ ] 2.4 重启判定改为 `isRestartable(code)`；保留旧数字码反查作为兼容分支（design D4，兼容逻辑只此一处）
- [ ] 2.5 退出原因经事件通道广播，载荷含 `code` / `message` / `detail`
- [ ] 2.6 未登记原因的重启加次数上限与退避，并在日志中显著标出（design 风险项）
- [ ] 2.7 集成测试：上报终态原因 → 不重启
- [ ] 2.8 集成测试：上报未登记原因 → 重启且重启计数递增
- [ ] 2.9 集成测试：傀儡直接 exit(1) 不上报 → 合成 `UNREPORTED_CRASH` 并重启
- [ ] 2.10 集成测试：**主动停止一个会忽略停止通知、最终被强杀的傀儡 → 记为 `USER_STOPPED` 且不重启**
- [ ] 2.11 集成测试：兼容路径——傀儡以旧数字码 `82` 退出且不上报 → 判定与本变更前一致

## 3. 任务侧：退出点改造

- [ ] 3.1 实现上报客户端：提交后等 ack，**带超时**，超时直接退出不阻塞（design D3）
- [ ] 3.2 改造 `READ_NO_REPLY_AUTO_REMINDER_MAIN` 的全部退出点（先改这一个，验证端到端）
- [ ] 3.3 改造 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 的全部退出点
- [ ] 3.4 改造 CLI 侧 `main.mjs` 与 `daemon-main.mjs`
- [ ] 3.5 逐点核对 0.2 清点出的退出点全部改造完毕（`DOWNLOAD_DEPENDENCIES` 的 `80` **不在范围内**，属 P5）
- [ ] 3.6 集成测试：ack 迟迟不返回时任务仍能按时退出

## 4. 移除注入链路

- [ ] 4.1 `run-common.ts` 不再注入 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`（守护侧的解析逻辑留到 P8 删）
- [ ] 4.2 更新 `run-common.test.ts`——它断言的注入行为被移除，这是本变更中**允许修改**的现有测试
- [ ] 4.3 确认 `getNoAutoRestartLegacyExitCodes()` 在本变更后是否仍有消费方；若无，标记为 deprecated 待 P8 删除

## 5. 验收

- [ ] 5.1 `pnpm test:unit` 全绿
- [ ] 5.2 E2E 全绿；「运行后立即停止 / 运行中停止」两条用例的行为与本变更前一致（不得出现停止后自动重启）
- [ ] 5.3 手工验证：制造一次登录失效，确认 UI 上呈现的是**带上下文的说明**而不是一个数字
- [ ] 5.4 CLI 链路冒烟：确认「有意退出透传 / 未知原因重启」的结论与本变更前逐条一致

## 6. 收尾

- [ ] 6.1 `openspec validate report-exit-reason-over-eventhub --strict` 通过
- [ ] 6.2 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P3 行标注对应的变更名
