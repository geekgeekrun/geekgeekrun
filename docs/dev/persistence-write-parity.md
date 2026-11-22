# 落库等价性验证（persistence write parity）

本文件给两条验证路径：一条可重复的 fixture 回放（自动），一条真实 BOSS 运行后的
计数对照（人工）。背景见归档变更 `retire-legacy-jsonl-protocol` 3.4 与
`verify-persistence-write-parity`。

## 自动：fixture 回放

- 基线：`packages/daemon/test-fixtures/persistence-write-parity.json`
- 测试：`packages/daemon/src/data/persistence-write-parity.test.ts`

测试在隔离 `GEEKGEEKRUN_HOME` 里启动真实 daemon，按 fixture 写入职位、开聊、标记、
聊天消息、LLM 用量与招聘状态，然后断言：

- `job_info`、`chat_startup_log`、`mark_as_not_suit_log`、`chat_message_record`、
  `llm_model_usage_record` 的行数；
- 视图里的 `salaryType` / `salaryLow` / `salaryHigh` / `salaryMonth` / `salaryDesc`、
  `markReason`、`notSuitReasons` 等关键字段；
- 同一职位重复写入不会让快照行数膨胀。

运行（Node 与 Electron 的 better-sqlite3 ABI 不同，先切到当前需要的 ABI）：

```bash
# 常规 Node 环境（pnpm test:unit 会先切 node ABI）
pnpm exec vitest run packages/daemon/src/data/persistence-write-parity.test.ts
```

若本机 `node_modules` 当前是 Electron ABI（例如刚跑过 `pnpm dev`），用 Electron 当 Node：

```bash
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron.exe \
  ./node_modules/vitest/vitest.mjs run packages/daemon/src/data/persistence-write-parity.test.ts
```

只读计数快照可用 `docs/dev/persistence-counts.mjs`（运行前后各跑一次，输出 JSON）：

```bash
ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron.exe docs/dev/persistence-counts.mjs
```

## 人工：真实 BOSS 运行前后对照

真实 BOSS 流程不纳入 E2E。跑一轮自动开聊前后，对运行时库执行同一组查询，按下面
规则判定。数据库路径：`$GEEKGEEKRUN_HOME/storage/public.db`（默认
`~/.geekgeekrun/storage/public.db`）。

```sql
-- 运行前、运行后各执行一次
SELECT 'boss_info' AS t, COUNT(*) AS n FROM boss_info
UNION ALL SELECT 'company_info', COUNT(*) FROM company_info
UNION ALL SELECT 'job_info', COUNT(*) FROM job_info
UNION ALL SELECT 'boss_info_change_log', COUNT(*) FROM boss_info_change_log
UNION ALL SELECT 'company_info_change_log', COUNT(*) FROM company_info_change_log
UNION ALL SELECT 'job_info_change_log', COUNT(*) FROM job_info_change_log
UNION ALL SELECT 'chat_startup_log', COUNT(*) FROM chat_startup_log
UNION ALL SELECT 'mark_as_not_suit_log', COUNT(*) FROM mark_as_not_suit_log
UNION ALL SELECT 'chat_message_record', COUNT(*) FROM chat_message_record
UNION ALL SELECT 'llm_model_usage_record', COUNT(*) FROM llm_model_usage_record
UNION ALL SELECT 'job_hire_status_record', COUNT(*) FROM job_hire_status_record
UNION ALL SELECT 'ai_match_record', COUNT(*) FROM ai_match_record;
```

判定规则：

1. **行数增量 = 任务实际动作数**：`chat_startup_log` 增量 = 本次成功开聊数；
   `mark_as_not_suit_log` 增量 = 本次标记数；`chat_message_record` 增量 = 本次采集到的
   收发消息条数；`llm_model_usage_record` 增量 = 本次实际模型请求数。
2. **同一职位不重复建快照**：同一 `encryptJobId` 连续处理两次，`job_info` 仍只有一行；
   `job_info_change_log` 只在关键字段变化时增加。
3. **字段抽查**：`job_info` 的 `salaryType`/`salaryLow`/`salaryHigh`/`salaryMonth`/
   `salaryDesc` 与页面一致；`mark_as_not_suit_log` 的 `markReason`/`notSuitReasons`
   与本次标记原因一致；`chat_startup_log` 的 `matchMethod`/`aiMatchRecordId`
   与配置一致。
4. **不出现空跑**：任务报告的成功数、界面显示数与上表增量一致；若不一致，先查
   `sqlite-plugin` 的 `[sqlite-plugin] daemon ... 失败，按既定策略丢弃本次写入`
   告警，再查 daemon 日志。

把运行前后的查询结果、任务报告数与判定结论附在该次运行的记录里。本文件只保留
汇总数字与判定，不保存原始 payload、cookie 或简历内容。

## 2026-11-22 真实运行验收记录

一次真实 BOSS 自动开聊（探针 `db-write-*` + 运行前后只读计数）结果：

| 表 | 运行前 | 运行后 | 增量 |
|---|---:|---:|---:|
| `job_info` | 155 | 196 | +41 |
| `job_info_change_log` | 156 | 197 | +41 |
| `boss_info` | 152 | 193 | +41 |
| `company_info` | 139 | 172 | +33 |
| `chat_startup_log` | 31 | 37 | +6 |
| `mark_as_not_suit_log` | 7 | 43 | +36 |
| `ai_match_record` | 25 | 67 | +42 |
| `job_hire_status_record` | 155 | 196 | +41 |
| `auto_start_chat_run_record` | 40 | 44 | +4 |

写库请求（全部 `ok`，0 failed）：

- `/api/records/jobs`：91 次，去重 43 个职位；43 个 `job_info` 行全部存在，`salaryType`/`salaryDesc` 无空值；每个职位一条 ChangeLog。
- `/api/records/chat-startup`：6 次 → `chat_startup_log +6`；`salaryType`/`salaryDesc` 全部非空，`matchMethod=2`、`aiMatchRecordId` 有值。
- `/api/records/not-suit`：36 次 → `mark_as_not_suit_log +36`；`markReason=3`、`notSuitReasons` 全部非空，`aiMatchRecordId` 有值。
- `/api/records/ai-match`：42 次 → `ai_match_record +42`。
- `/api/records/hire-status`：91 次（upsert）→ `job_hire_status_record +41`。
- `/api/records/jobs` 的 91 次请求对应 43 个唯一职位：`job_info` 只增加 41 行，说明 2 个职位在运行前已存在，未重复建行。

结论：本次真实运行中，写请求数与落库增量逐项对齐，没有丢写、没有空薪资/空原因，改造后的端点写入路径通过验证。注意这不是「迁移前旧实现 vs 新实现」的逐字段 diff（旧实现已删除），而是「每次成功写请求 ↔ 预期行数/字段」的等价性验收。
