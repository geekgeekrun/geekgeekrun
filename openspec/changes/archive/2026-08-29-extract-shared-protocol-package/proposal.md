## Why

退出码这件事现在被拆在**两份枚举、两套重启规则、一个环境变量**里：

- `packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs`（6 个成员）与 `packages/ui/src/common/enums/auto-start-chat.ts`（7 个，多一个 `LLM_UNAVAILABLE=86`）各维护一份，靠人工同步；
- CLI 守护（`daemon-main.mjs`）的规则是「**码在枚举内 ⇒ 不重启、直接透传**」，UI 守护（`pm/daemon.js`）的规则是「**码在 `noAutoRestartExitCodeSet` 内 ⇒ 不重启**」，而该集合由 `run-common.ts` 手写三个成员经 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 环境变量以逗号分隔字符串注入；
- 于是同一个码在两条链路上的语义并不一致：`81/83/84` 在 UI 下会被重启，在 CLI 下不会。这个差异今天没有任何一处代码或 spec 写明，只能靠读两个守护的实现反推。

后续 infra 重构（见 `docs/geekgeekrund-refactor-blueprint.md`）要把退出码换成「退出原因」、把文件管道换成 WebSocket EventHub，这两件事都需要一个**被所有进程共享的协议定义**先落地。本变更是那份规划的 P0：先把协议抽成一个包，行为保持不变，为后面每一步准备好唯一的事实来源。

先做这一步的另一个理由是它**零风险且可独立验证**——纯抽取，两套现有单测（`enums.test.mjs`、`auto-start-chat.test.ts`）就是它的回归门。

## What Changes

- **新增包 `@geekgeekrun/protocol`（`packages/protocol`）**：纯 ESM、**无构建步骤**（`.mjs` + 手写 `.d.ts`），可被 CLI 的 `.mjs`、UI 主进程 TS、渲染层 Vue、以及 P1 的 daemon 同时直接引用。
- **退出原因注册表 `exit-reasons.mjs`**：以字符串 `code` 为主键的单一注册表，每条携带 `legacyExitCode`（旧数字码）、`restartable`（是否可重启）、`message`（面向用户的中文说明）。
- **两个不同的问题，两个不同的判定**——这是本变更的核心建模决定：
  - `isKnownLegacyExitCode(n)`：这个数字码是不是程序**有意**退出的？→ CLI 守护「透传而非重启」用它；
  - `isRestartable(code)`：这个原因**该不该**重启？→ UI 守护与 P3 用它，**注册表里查不到的 code 一律返回 `true`**。
  今天两条链路的差异正来自把这两个问题混作一谈；注册表把它们分开表达，两边规则都能各自如实成立。
- **两处枚举收敛为该注册表的派生视图**：`enums.mjs` 与 `auto-start-chat.ts` 的 `AUTO_CHAT_ERROR_EXIT_CODE` 改为由注册表生成（名 → 码 + 码 → 名 的双向映射结构保持不变），调用点一律不动。
- **`run-common.ts` 的手写 no-restart 列表改为派生**：`[PUPPETEER_IS_NOT_EXECUTABLE, LOGIN_STATUS_INVALID, LLM_UNAVAILABLE]` → 由 `restartable === false && legacyExitCode !== 0` 过滤得出，结果仍是 `{82, 85, 86}`，`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的注入格式不变。
- **一处刻意的、当前不可观测的语义收敛**：CLI 侧枚举将补齐 `LLM_UNAVAILABLE=86`，因此 CLI 守护的「已知码」集合从 6 个变为 7 个。`main.mjs` 今天不产出 86，故运行时行为无变化；但 `enums.test.mjs` 中断言「恰好 6 个名」的结构性用例需随之更新。这是本变更**唯一**的行为面改动，其余均为纯抽取。
- **事件名与 DTO 类型进包但不铺开**：`events.mjs` / `types.d.ts` 先收录当前已存在且稳定的 10 个守护消息 `type` 与其载荷形状，作为 P1 新协议的落脚点。**本变更不改写现有那 40 余处 `type: 'xxx'` 字面量**——旧 JSONL 协议将在 P1 并存、P8 删除，对注定要删的代码做大规模替换没有收益。
- **不做**：不改任何退出码的数值、不改重启的实际结果、不引入 WebSocket/HTTP、不动 `RECHAT_CONTENT_SOURCE` 等与退出无关的枚举。

## Capabilities

### New Capabilities

- `shared-protocol`: 跨进程共享的协议定义包——退出原因注册表（字符串 code、旧数字码双向映射、`restartable` 语义与「未登记即可重启」的默认规则）、事件名常量与 DTO 类型的唯一事实来源，以及它对消费方的形态约束（无构建步骤、可被 ESM 与 TS 同时直接引用）。

### Modified Capabilities

- `process-management`: 两条 requirement 的陈述随之失效，需更新——
  - 「worker 生命周期管理与基于退出码的自动重启」：`noAutoRestartExitCodeSet` 的来源由 `run-common.ts` 手写列表改为注册表派生，集合内容不变（`{0, 82, 85, 86}`）；
  - 「CLI 链路的守护重启策略（独立于 UI pm 守护进程）」：「CLI 与 UI 各维护一份基本一致的退出码枚举……其中 UI 版多一个 `LLM_UNAVAILABLE=86`」这句不再成立——两者收敛为同一注册表的派生视图，CLI 的已知码集合补齐 86。

## Impact

- **新增**：`packages/protocol/`（`package.json`、`exit-reasons.mjs`、`events.mjs`、`types.d.ts`、`exit-reasons.test.mjs`）；`packages/ui`、`packages/run-core-of-geek-auto-start-chat-with-boss` 各加一条 `workspace:*` 依赖。
- **改动**：`packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs`（改为派生）、`packages/ui/src/common/enums/auto-start-chat.ts`（同上）、`packages/ui/src/main/features/run-common.ts`（no-restart 列表改派生）。调用点（`daemon-main.mjs`、`main.mjs`、两个 worker flow、`RunningOverlay/index.vue`、`pm/daemon.js`）**均不改**。
- **测试**：需改动**两个**现有测试文件——
  - `enums.test.mjs` 的「恰好 6 个名」结构性用例更新为 7；
  - `run-common.test.ts` 中断言注入字符串的那一条：它以 `[...].join(',')` **钉死了顺序**，而注入值是一个集合（守护侧解析成 Set），顺序从不构成契约。改为按集合比对，断言语义不变（仍要求恰好是这三个码）。
  `auto-start-chat.test.ts` 应当**一字不改地继续通过**。新增 `packages/protocol/exit-reasons.test.mjs` 覆盖双向映射、未登记 code 默认可重启、派生视图与旧枚举逐字段等价。
- **配置**：`vitest.config.ts` 的 node project `include` 与 coverage `include` 需加入 `packages/protocol/**`（新包属可测范围，不进 `coverage.exclude`）。
- **风险**：低。唯一需要盯的是 UI 侧 `AUTO_CHAT_ERROR_EXIT_CODE` 由 TS `enum` 改为派生对象后的**类型面**兼容（现有用法全在值位置，但 `enum` 的类型语义会变化）——design.md 给出具体取舍。
- **后续解锁**：P1（daemon 服务化）与 P3（退出原因迁移）都以本包为前置。
