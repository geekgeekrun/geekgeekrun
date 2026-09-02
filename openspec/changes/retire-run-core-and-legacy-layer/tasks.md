## Preconditions

- [x] P0–P8 全部归档（已完成）
- [x] daemon 跑起来（NestJS + HTTP + WS，进程组 + IdleSupervisor + RestartPolicy 全在）
- [x] sqlite-plugin 已迁为 daemon HTTP client（不再有 DataSource）
- [x] 全量测试当前全绿（删除前先确认基准）

## Tasks

### 1. 删旧脚手架 run-core

- [ ] 1.1 全仓确认零消费方（除 root package.json start 脚本）
  - `rg -rn "run-core-of-geek-auto-start-chat-with-boss" packages/ --glob "*.{ts,mjs,json}"`
  - 预期只剩注释引用，无 import

- [ ] 1.2 删除 `packages/run-core-of-geek-auto-start-chat-with-boss/` 整个目录
  - 包含 daemon-main.mjs（旧 JSONL socket daemon）+ main.mjs（旧 worker 入口）+ enums.mjs（旧枚举）+ daemon-main.test.mjs + enums.test.mjs

### 2. 删 ui 旧枚举派生层

- [ ] 2.1 删除 `packages/ui/src/common/enums/auto-start-chat.ts`
  - 它唯一的 legacy 层消费方 `run-core/enums.mjs` 已被删
  - 它的导出 `AUTO_CHAT_ERROR_EXIT_CODE` 在 ui 主流程里已无人引用

- [ ] 2.2 删除 `packages/ui/src/common/enums/auto-start-chat.test.ts`

### 3. 删 protocol 包 legacy 外部导出层

- [ ] 3.1 删 exit-reasons.mjs 中 reason 对象上的 `legacyExitCode` 字段
  - REASON_LIST（导出数组）里的 7 个 reason 删 legacyExitCode 属性
  - USER_STOPPED / USER_REFUSED_CONTINUE 原本就没有，不动

- [ ] 3.2 删 REASON_LIST_WITH_LEGACY_CODE 常量 + 相关注释

- [ ] 3.3 删以下导出函数：
  - `isKnownLegacyExitCode(legacyExitCode)`
  - `toLegacyExitCode(code)`
  - `fromLegacyExitCode(legacyExitCode)`
  - `getNoAutoRestartLegacyExitCodes()`
  - `buildLegacyExitCodeEnum()`

- [ ] 3.4 **保留内部常量**：`CODE_BY_LEGACY_EXIT_CODE` Map —— resolveExitReason 兜底路径要靠它
  - resolveExitReason 内部改成直接调 `CODE_BY_LEGACY_EXIT_CODE.has()` / `CODE_BY_LEGACY_EXIT_CODE.get()`，不再调已删的 fromLegacyExitCode

- [ ] 3.5 删 exit-reasons.test.mjs 中 legacy 相关测试：
  - `describe('旧数字码双向映射')` 整个 describe
  - `describe('包的形态约束')` 里 `legacyExitCode !== 0` 相关断言
  - USER_REFUSED_CONTINUE describe 里"不进旧枚举 / 不进不重启数字码集合"相关断言
  - 保留 USER_REFUSED_CONTINUE 的 restartable=false / 无 legacyExitCode 属性断言（把"无 legacyExitCode 属性"改成"resolveExitReason 不会产出它"）

### 4. 改启动脚本

- [ ] 4.1 root `package.json` `start` 脚本：
  - 旧：`pnpm run rebuild:better-sqlite3:node && node ./packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs`
  - 新：`pnpm --filter @geekgeekrun/daemon build && node ./packages/daemon/dist/index.js`
  - 删除 rebuild:better-sqlite3:node 依赖（daemon 不再用 better-sqlite3）

- [ ] 4.2 同步改 `test:e2e` 脚本里的启动方式（如果有）

### 5. 验证 & 收尾

- [ ] 5.1 全仓 grep run-core-of-geek-auto-start-chat-with-boss —— 只剩注释（允许）
- [ ] 5.2 全仓 grep legacyExitCode / toLegacyExitCode / fromLegacyExitCode —— 只剩 protocol 内部 CODE_BY_LEGACY_EXIT_CODE + resolveExitReason 兜底
- [ ] 5.3 daemon tsc + sqlite-plugin tsc + ui tsc —— 全绿
- [ ] 5.4 全量测试 `vitest run` —— daemon 218 + sqlite-plugin 23 + 其他包全绿；protocol 包减一半 legacy 相关测试
- [ ] 5.5 openspec validate retire-run-core-and-legacy-layer --strict
- [ ] 5.6 git commit + 归档
