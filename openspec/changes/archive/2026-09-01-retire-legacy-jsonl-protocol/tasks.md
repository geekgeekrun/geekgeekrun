## 0. 前置：重取全部 delta（不是提醒，是前置条件）

- [ ] 0.1 确认 P0–P7 均已归档；以**届时的主 spec 正文**为基线重取本变更 `specs/` 下全部 delta——本文件写作时的 delta 是对着旧正文写的，直接沿用会在 archive 时把陈旧内容写回主 spec，**且不会被任何测试发现**（design 风险项）
- [ ] 0.2 重新清点待拆除物（proposal 中的表格），确认每一项的位置与状态与当时一致

## 1. 就绪判定切换

- [ ] 1.1 拉起方的就绪判定由读 fd 3 的 `DAEMON_READY` / `DAEMON_FATAL` 改为对 `/healthz` 探活轮询
- [ ] 1.2 轮询设**总时限与退避**，超时视为启动失败——fd 3 时代由两条消息直接区分的「还没起来」与「起不来」，现在要由调用方区分（design D3）
- [ ] 1.3 探活函数与 P2 单例仲裁中的探活**复用同一份实现**，不各写一遍
- [ ] 1.4 删除守护进程侧的 fd 3 写出与拉起方的 `stdio[3]` 读取

## 2. 收编依赖下载进程

- [ ] 2.1 `DOWNLOAD_DEPENDENCIES` 的进度回传与错误上报由 fd 3 改为统一通道
- [ ] 2.2 其退出码 `80` 改为退出原因上报（P5 已建好出口，当时未收编）
- [ ] 2.3 E2E：依赖下载流程行为不变

## 3. 任务写库改走端点（唯一的实质改造，单独提交）

- [ ] 3.1 `sqlite-plugin` 的 hook 落库实现由「直接持有 DataSource 写入」改为「调用守护进程端点」；任务代码不感知（仍只是触发 hook）
- [ ] 3.2 **明确选择落库失败的处置策略**（阻塞重试 / 丢弃并记录 / 本地缓冲异步补写），写进代码注释；MUST NOT 静默丢弃、MUST NOT 无限阻塞任务主流程（design D2 与 Open Questions——必须定，不能默认）
- [ ] 3.3 CLI 链路（`main.mjs`）同步改造
- [ ] 3.4 验收：跑一轮真实任务，**比对落库条数**与改造前一致（不是「没报错」就算过）
- [ ] 3.5 验收：制造守护进程不可达的情形，确认任务按既定策略处置且不卡死

## 4. 删除兼容层与旧协议（按依赖倒序，每步删完跑全量测试）

- [ ] 4.1 删数字退出码兼容层：`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的注入与解析、`fromLegacyExitCode()` 反查、注册表的 `legacyExitCode` 字段与派生枚举视图
- [ ] 4.2 删 `_callbackUuid` 配对（守护侧与客户端侧两处）
- [ ] 4.3 删 JSONL `net` 服务器与 `split2` 解析
- [ ] 4.4 删 `connect-to-daemon.ts`
- [ ] 4.5 删 `packages/pm` 整包及其在 `packages/ui/package.json` 中的依赖声明
- [ ] 4.6 删 `attachListenerForKillSelfOnParentExited.ts` 的 ppid 轮询兜底（design D4：此时连接判据已足够可靠，进程组清理是更强保证）
- [ ] 4.7 每删一项立即跑全量单测 + E2E；红了说明还有人在用（`grep` 抓不到动态 import 与拼出来的路径，不能只靠它）

## 5. 验收

- [ ] 5.1 `grep -r "_callbackUuid\|split2\|DAEMON_READY\|legacyExitCode\|@geekgeekrun/pm"` 全仓**归零**
- [ ] 5.2 `grep -rn "initDb(\|new SqlitePlugin"` 只剩守护进程与 `sqlite-plugin` 自身
- [ ] 5.3 `pnpm test:unit` 全绿；`pnpm test:coverage` 不跌破门槛（删除大量代码会改变分母，需复核 coverage include/exclude）
- [ ] 5.4 `pnpm --filter geekgeekrun-ui build:unpack` 后 `pnpm test:e2e` 全绿，跑完无残留进程
- [ ] 5.5 CLI 链路完整冒烟：`pnpm start` 跑通一轮
- [ ] 5.6 复核本变更**没有新增任何功能**——若有，说明范围失控（proposal Non-Goals）

## 6. 收尾

- [ ] 6.1 `openspec validate retire-legacy-jsonl-protocol --strict` 通过
- [ ] 6.2 记录 design Open Question（落库失败处置策略）的实际选择
- [ ] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P8 行标注对应的变更名，并复核蓝图中已无与现状不符的表述
