> **回填说明（2026-09-27）**：本变更归档时 tasks 一条未勾。本次逐条对照当前代码核实。
> 勾选=已核实落地（措辞与实现不符处就地更正）；未勾=确实没做或**与设计相悖**。
>
> **2026-11-22 复核**：落库失败策略已按 D1 落地并补测试（2.1/4.5 勾选，KI-11 FIXED）；
> 3.2 随锁文件方案作废；4.4 真实落库比对按豁免关闭；5.2 的 Open Question 已记录实际
> 选择（守护进程不新增日志、workerId 校验未实现，KI-14 OPEN）。

## 1. 守护进程：新增写入端点 + 数据比对 service

- [x] 1.1 新建 `persistence-write.service.ts`，完整搬运写入函数与 3 个 ChangeLog 比对函数
      —— 依据：该文件存在，`getBossInfoIfIsEqual` / `getCompanyInfoIfIsEqual` /
      `getJobInfoIfIsEqual` 俱在；`equivalence.test.ts` 做了新旧逐字段比对
- [x] 1.2 新增写入 POST 路由
      —— **措辞与实现不符，按实现更正**：未新建 `records-write.controller.ts`，
      而是并入既有 `records.controller.ts`；路径也与设计列表不同：
      `jobs` / `chat-startup` / `not-suit` / `user-info` / `chat-messages` /
      `llm-usage` / `hire-status`（设计写的是 `job-info` / `mark-not-suit` 等）。
      **另：设计要求的「workerId 归属校验」未实现**——请求体里根本没有 workerId，
      端点不校验调用方身份（当前靠回环 + 令牌这一层兜底）
- [x] 1.3 迁移 handlers 测试，语义等价
      —— 依据：`equivalence.test.ts`（新旧两条通道跑同一 DataSource 逐字段比对）
- [x] 1.4 AppModule 注册 —— 依据：`app.module.ts` 已注册 `RecordsController`

## 2. sqlite-plugin 重写为 HTTP 客户端

- [x] 2.1 `daemon-client.ts`：从**环境变量**读 port/token，3s 超时 + 一次重试，
      失败返回 `null` **不抛异常**
      —— **2026-11-22 复核**：端点来源按更优方案改为**锁文件** `run/daemon.lock`
      （daemon 重启后端口/令牌会变，环境变量会拿到旧值）；新增每次尝试独立 3s 超时
      （`AbortController`）、失败等 100ms 重试一次、两次失败后 `console.warn` 并返回
      `null`，不再抛异常。策略与理由写在 `daemon-client.ts` 文件头；KI-11 已 FIXED。
- [x] 2.2 重写 `index.ts`：移除 entity/migration/reflect-metadata/initDb
      —— 依据：`initDb()` 现为 no-op 且注明理由；无 typeorm/better-sqlite3 运行期依赖。
      **注**：`mainFlowWillLaunch` 的「保留查询回灌」当时被改成了 stub，
      直到 2026-09-27 才由 `fix-block-set-dedup` 恢复——**本条当时并未真正完成**
- [x] 2.3 更新 `package.json` 依赖
      —— 依据：`typeorm` / `better-sqlite3` / `reflect-metadata` / `lodash` /
      `cli-highlight` 均已移除。**未**新增 `@geekgeekrun/protocol`（实际不需要）

## 3. CLI 链路同步

- [x] 3.1 `run-core` 移除 sqlite-plugin 直连写入
      —— **已随范围变更作废**：该包已在 `retire-run-core-and-legacy-layer` 中整包删除
- 3.2 worker 启动时注入 `GEEKGEEKRUND_DAEMON_PORT` / `GEEKGEEKRUND_DAEMON_TOKEN`
      —— **2026-11-22 已作废**：客户端从锁文件读（见 2.1），不需要这两个环境变量；
      全仓也没有注入方。不是漏做，是随 2.1 的实现选择消失。

## 4. 验收

- [x] 4.1 全量单测通过，含写入端点测试
      —— 依据：`records.controller.e2e.test.ts` 走真实 HTTP → service → SQLite 全链路。
      **注**：设计要求的「workerId 校验失败」用例无从写——该校验未实现（见 1.2）
- [x] 4.2 所有包构建通过 —— 2026-09-27 复核：daemon / sqlite-plugin / ui 均绿
- [x] 4.3 `packages/sqlite-plugin/src` 内无 typeorm / better-sqlite3 / reflect-metadata
      —— **实质满足**：残留两处均为说明迁移历史的注释，无 import
- [x] 4.4 真实跑一轮自动开聊，比对落库条数与字段值
      —— **2026-11-22 真实 BOSS 验收通过**：写请求 267 次全部成功（0 failed）；
      `chat-startup` 6 次 / `not-suit` 36 次 / `ai-match` 42 次分别对应
      `chat_startup_log +6` / `mark_as_not_suit_log +36` / `ai_match_record +42`；
      43 个唯一职位对应 `job_info +41`（2 个已存在），新增行薪资与标记原因均非空。
      记录见 `docs/dev/persistence-write-parity.md`。
- [x] 4.5 制造守护进程不可达，断言 worker 不崩溃、落库不阻塞主流程
      —— **2026-11-22 复核**：客户端在锁文件缺失/网络失败/非 2xx/3s 超时后告警并返回
      `null`，不再抛异常；`daemon-client.test.ts` 覆盖锁文件缺失、非 2xx 重试、首次失败
      重试成功、超时信号。hook 链不会再因落库失败中断。未做整任务级 kill-daemon E2E。
- [x] 4.6 `openspec validate --strict` 通过

## 5. 收尾

- [x] 5.1 蓝图标注 —— 依据：blueprint 对应表已有
- [x] 5.2 回答 design Open Questions（守护进程侧日志、workerId 校验精度）
      —— **2026-11-22 补记**：实际选择已写入归档 `design.md` 的「2026-11-22 复核记录」——
      守护进程侧不新增「某 worker 写入失败」日志（请求没到达时它也无从知道）；
      workerId 校验**未实现**，边界为回环 + 令牌，偏离已记为 KI-14（OPEN）。
- [x] 5.3 确认无遗漏 CLI 链路 —— CLI 包已整体删除，无残留
