> **回填说明（2026-09-27）**：归档时 4/21。本次逐条对照代码核实。
> 一处措辞更正见 2.1：该文件当时**未删除**（其它枚举仍在用），只删了其中的
> `AUTO_CHAT_ERROR_EXIT_CODE`——而那个删除实际发生在 2026-09-27，不是本变更。

## Preconditions

- [x] P0–P8 全部归档（已完成）
- [x] daemon 跑起来（NestJS + HTTP + WS，进程组 + IdleSupervisor + RestartPolicy 全在）
- [x] sqlite-plugin 已迁为 daemon HTTP client（不再有 DataSource）
- [x] 全量测试当前全绿（删除前先确认基准）

## Tasks

### 1. 删旧脚手架 run-core

- [x] 1.1 全仓确认零消费方（除 root package.json start 脚本）
      —— 依据：全仓已无 run-core 引用（仅注释）
  - `rg -rn "run-core-of-geek-auto-start-chat-with-boss" packages/ --glob "*.{ts,mjs,json}"`
  - 预期只剩注释引用，无 import

- [x] 1.2 删除 `packages/run-core-of-geek-auto-start-chat-with-boss/` 整个目录
      —— 依据：目录已不存在
  - 包含 daemon-main.mjs（旧 JSONL socket daemon）+ main.mjs（旧 worker 入口）+ enums.mjs（旧枚举）+ daemon-main.test.mjs + enums.test.mjs

### 2. 删 ui 旧枚举派生层

- [x] 2.1 删除 `packages/ui/src/common/enums/auto-start-chat.ts`
      —— **措辞与实际不符**：`auto-start-chat.ts` **仍存在**（`RECHAT_CONTENT_SOURCE` 等 4 个枚举仍有 13–15 处消费方）。本变更实际只是不再需要其中的 `AUTO_CHAT_ERROR_EXIT_CODE`；该常量的真正删除发生在 2026-09-27 的 `tidy-migration-leftovers`（彼时它已零消费方）
  - 它唯一的 legacy 层消费方 `run-core/enums.mjs` 已被删
  - 它的导出 `AUTO_CHAT_ERROR_EXIT_CODE` 在 ui 主流程里已无人引用

- [x] 2.2 删除 `packages/ui/src/common/enums/auto-start-chat.test.ts`
      —— 依据：该测试文件已不存在

### 3. 删 protocol 包 legacy 外部导出层

- [x] 3.1 删 exit-reasons.mjs 中 reason 对象上的 `legacyExitCode` 字段
      —— 依据：`exit-reasons.mjs` 的 reason 对象已无 legacyExitCode，并有断言其不存在的单测
  - REASON_LIST（导出数组）里的 7 个 reason 删 legacyExitCode 属性
  - USER_STOPPED / USER_REFUSED_CONTINUE 原本就没有，不动

- [x] 3.2 删 REASON_LIST_WITH_LEGACY_CODE 常量 + 相关注释
      —— 依据：`REASON_LIST_WITH_LEGACY_CODE` 已无定义

- [x] 3.3 删以下导出函数：
      —— 依据：五个 legacy 导出函数全部删除（仅存说明其已删的注释）
  - `isKnownLegacyExitCode(legacyExitCode)`
  - `toLegacyExitCode(code)`
  - `fromLegacyExitCode(legacyExitCode)`
  - `getNoAutoRestartLegacyExitCodes()`
  - `buildLegacyExitCodeEnum()`

- [x] 3.4 **保留内部常量**：`CODE_BY_LEGACY_EXIT_CODE` Map —— resolveExitReason 兜底路径要靠它
      —— 依据：`CODE_BY_LEGACY_EXIT_CODE` 保留，供 resolveExitReason 第 3 条兜底路径反查
  - resolveExitReason 内部改成直接调 `CODE_BY_LEGACY_EXIT_CODE.has()` / `CODE_BY_LEGACY_EXIT_CODE.get()`，不再调已删的 fromLegacyExitCode

- [x] 3.5 删 exit-reasons.test.mjs 中 legacy 相关测试：
      —— 依据：legacy 相关测试已移除
  - `describe('旧数字码双向映射')` 整个 describe
  - `describe('包的形态约束')` 里 `legacyExitCode !== 0` 相关断言
  - USER_REFUSED_CONTINUE describe 里"不进旧枚举 / 不进不重启数字码集合"相关断言
  - 保留 USER_REFUSED_CONTINUE 的 restartable=false / 无 legacyExitCode 属性断言（把"无 legacyExitCode 属性"改成"resolveExitReason 不会产出它"）

### 4. 改启动脚本

- [x] 4.1 root `package.json` `start` 脚本：
      —— 依据：root `start` 现为 `pnpm --filter @geekgeekrun/daemon build && node ./packages/daemon/dist/index.js`。**副作用需记一笔**：`pnpm start` 从此不再是「跑一轮 CLI 自动开聊」，而是「启动守护进程」——README/蓝图若仍按旧义描述需复核
  - 旧：`pnpm run rebuild:better-sqlite3:node && node ./packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs`
  - 新：`pnpm --filter @geekgeekrun/daemon build && node ./packages/daemon/dist/index.js`
  - 删除 rebuild:better-sqlite3:node 依赖（daemon 不再用 better-sqlite3）

- [x] 4.2 同步改 `test:e2e` 脚本里的启动方式（如果有）
      —— 依据：`test:e2e` 为 `playwright test`，不涉及 run-core

### 5. 验证 & 收尾

- [x] 5.1 全仓 grep run-core-of-geek-auto-start-chat-with-boss —— 只剩注释（允许）
      —— 依据：仅剩注释
- [x] 5.2 全仓 grep legacyExitCode / toLegacyExitCode / fromLegacyExitCode —— 只剩 protocol 内部 CODE_BY_LEGACY_EXIT_CODE + resolveExitReason 兜底
      —— 依据：只剩 protocol 内部的 CODE_BY_LEGACY_EXIT_CODE 与其兜底路径
- [x] 5.3 daemon tsc + sqlite-plugin tsc + ui tsc —— 全绿
      —— 2026-09-27 复核：daemon / sqlite-plugin 构建通过；**ui tsc 仍有 121 个历史类型错误**（已由棘轮锁住，非本变更引入）
- [x] 5.4 全量测试 `vitest run` —— daemon 218 + sqlite-plugin 23 + 其他包全绿；protocol 包减一半 legacy 相关测试
      —— 2026-09-27 复核：全量 1026 例全绿
- [x] 5.5 openspec validate retire-run-core-and-legacy-layer --strict
      —— 依据：已通过 validate 并归档
- [x] 5.6 git commit + 归档
      —— 依据：已提交并归档
