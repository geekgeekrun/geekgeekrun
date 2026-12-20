## 1. 新建 `packages/protocol`（此阶段无人消费，可独立验证）

- [x] 1.1 建 `packages/protocol/package.json`：`name: "@geekgeekrun/protocol"`、`private: true`、**无 `dependencies`**、**无 build 脚本**（对齐 `@geekgeekrun/utils`）；验证 `pnpm install` 后 `packages/*` glob 已收录该包，且 `node_modules/@geekgeekrun/protocol` symlink 存在
- [x] 1.2 写 `exit-reasons.mjs`：以字符串 code 为主键的注册表，每条含 `legacyExitCode` / `restartable` / `message`；七条取值按 spec 固定（`NORMAL=0`、`COOKIE_INVALID=81`、`LOGIN_STATUS_INVALID=82`、`ERR_INTERNET_DISCONNECTED=83`、`ACCESS_IS_DENIED=84`、`PUPPETEER_IS_NOT_EXECUTABLE=85`、`LLM_UNAVAILABLE=86`）
- [x] 1.3 导出两个互不推导的判定（design D3）：`isKnownLegacyExitCode(n)`（未登记 ⇒ `false`）与 `isRestartable(code)`（**未登记 ⇒ `true`**）；另导出 `toLegacyExitCode` / `fromLegacyExitCode` / `getNoAutoRestartLegacyExitCodes()` / `buildLegacyExitCodeEnum()`
- [x] 1.4 写 `events.mjs` 与 `types.d.ts`：收录现存 10 个守护消息 `type` 常量与其载荷形状（design D6）；**不改写任何现有字面量调用点**，验证方式为 `grep` 确认本变更未触碰 `pm/daemon.js` 与各 `type: 'xxx'` 处
- [x] 1.5 写 `exit-reasons.test.mjs`：覆盖 ① 七条 `legacyExitCode` 取值 ② 双向映射往返一致 ③ 未登记 code 判定为可重启 ④ 未登记数字码判定为非有意退出 ⑤ `getNoAutoRestartLegacyExitCodes()` 恰为 `{82,85,86}`；验证 `pnpm test:unit` 中该文件全绿
- [x] 1.6 `vitest.config.ts` 的 node project `include` 与 `coverage.include` 各加 `packages/protocol/**`（新包属可测范围，**不进** `coverage.exclude`）；验证 `pnpm test:coverage` 中该包出现在覆盖率报告且不拉低 80% 门槛

## 2. 两处枚举收敛为派生视图

- [x] 2.1 `packages/run-core-of-geek-auto-start-chat-with-boss/package.json` 加 `"@geekgeekrun/protocol": "workspace:*"`；`enums.mjs` 改为 `buildLegacyExitCodeEnum()` 的产物，双向映射结构不变
- [x] 2.2 更新 `enums.test.mjs` 的两处结构性断言：`EXPECTED` 补入 `LLM_UNAVAILABLE: 86`，「条目数 = 名数 × 2」与「数值集合」随之变为 7 项（design D5，本变更**唯一**允许修改的现有测试）
- [x] 2.3 `packages/ui/package.json` 加同一条 `workspace:*` 依赖；`src/common/enums/auto-start-chat.ts` 的 `AUTO_CHAT_ERROR_EXIT_CODE` 改为注册表派生对象（design D2），同文件其余枚举（`RECHAT_*` / `OPEN_CONTENT_SOURCE` / `RUNNING_STATUS_ENUM`）**原样不动**
- [x] 2.4 验证 `packages/ui/src/common/enums/auto-start-chat.test.ts` **一字不改地通过**——这是 UI 侧零行为变更的直接证据
- [x] 2.5 `grep` 复核全仓对 `AUTO_CHAT_ERROR_EXIT_CODE` 的引用全部仍在值位置（`RunningOverlay/index.vue`、两个 worker flow、`run-common.ts` 及各测试），确认无一处把它当类型用

## 3. 重启策略改从注册表读

- [x] 3.1 `packages/ui/src/main/features/run-common.ts` 的手写三项列表改为 `getNoAutoRestartLegacyExitCodes()`；`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的变量名与逗号分隔格式不变
- [x] 3.2 `run-common.test.ts` 中以 `[...].join(',')` **钉死注入顺序**的那一条改为按集合比对——注入值是集合（守护侧解析成 Set），顺序从不构成契约；断言语义不变（仍要求恰好 `{82, 85, 86}` 三个码）

## 4. 打包与类型解析

- [x] 4.1 `packages/ui/electron.vite.config.ts` 的 `externalizeDepsPlugin({ exclude })` 加入 `@geekgeekrun/protocol`（design D7），使其像 `@geekgeekrun/utils` 一样打进 main bundle
- [x] 4.2 跑 `pnpm --filter geekgeekrun-ui typecheck`：若 `.d.ts` 在 `moduleResolution: "node"` 下未被解析而退回 `any`，**接受该结果**并在 `packages/protocol/README.md` 记一句原因；**MUST NOT** 为此修改 `@electron-toolkit/tsconfig` 基座
- [x] 4.3 跑 `pnpm --filter geekgeekrun-ui build`，确认渲染层能处理 workspace symlink 下的 `.mjs`（`RunningOverlay` 经 `auto-start-chat.ts` 间接引用协议包）

## 5. 全链路验收

- [x] 5.1 单测全绿（80 文件 / 678 用例，经 `npx vitest run`）；`git diff --stat -- '*.test.*'` 只出现 `enums.test.mjs` 与 `run-common.test.ts` 两个文件，且两处改动都属「解除过度约束」而非「迁就行为变化」。**注**：`pnpm test:unit` 的前置步骤 `rebuild:better-sqlite3:node` 需联网重新拉取预编译产物，在本机网络受限下失败；better-sqlite3 当时已是 node ABI，该前置步骤实际无须执行，故直接跑 vitest。与本变更无关，另见交付说明
- [x] 5.2 `pnpm test:coverage` 通过 80% 行覆盖率门槛
- [x] 5.3 `build:unpack` 后跑 `pnpm test:e2e`：**43/43 通过（3.1 分钟）**；并直接在 `app.asar` 内确认 `out/main/index.js` 已内联协议内容、无残留 `require("@geekgeekrun/protocol")`（D7 验收口径）。**注**：本机为 Apple Silicon，产物在 `dist/mac-arm64/`，而 `e2e/fixtures/electron-app.ts` 的候选清单只有 `dist/mac/`，需以 `GGR_E2E_APP_PATH` 显式指定，否则回退裸 electron、每个用例卡满 60s 超时。属既有 E2E 工装缺口，与本变更无关
- [x] 5.4 CLI 链路冒烟：确认 `daemon-main.mjs` 的「已知码透传 / 未知码重启」判定对 `81/82/83/84/85` 的结论与迁移前逐条一致，且 `86` 现在落入「已知码」分支

## 6. 收尾

- [x] 6.1 `openspec validate extract-shared-protocol-package --strict` 通过
- [x] 6.2 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P0 行标注对应的变更名（已随「对应的 OpenSpec 变更」对照表落地）
