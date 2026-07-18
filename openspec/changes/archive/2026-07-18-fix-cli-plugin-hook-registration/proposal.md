## Why

KI-1（见 `openspec/KNOWN-ISSUES.md`）：CLI 主入口 `pnpm start` 一启动即崩溃。`packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs` 的 `hooks` 对象未定义 `jobDetailIsGetFromRecommendList` 与 `jobMarkedAsNotSuit`，而 `initPlugins(hooks)` 会在 `mainLoop` 之前调用 `SqlitePlugin.apply(hooks)`，其中 `hooks.jobDetailIsGetFromRecommendList.tapPromise(...)`（`sqlite-plugin/src/index.ts:216`）与 `hooks.jobMarkedAsNotSuit.tapPromise(...)`（`:239`）对 `undefined` 取属性，**在注册期立即抛 `TypeError`**。daemon 随后陷入重启死循环，纯 CLI 用法完全不可用。

这两个 hook 目前仅在 UI worker（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:111,114`）定义。

## What Changes

- 在 CLI `main.mjs` 的 `hooks` 对象中补齐两个缺失 hook，签名与 UI worker 保持一致：
  - `jobDetailIsGetFromRecommendList: new AsyncSeriesHook(['userInfo'])`
  - `jobMarkedAsNotSuit: new AsyncSeriesHook(['positionInfoDetail', 'markDetail'])`
- 补充一条现状之外的**接口契约 requirement**（auto-chat-core）：凡调用 `mainLoop` 的宿主 MUST 提供其所触发、以及所注册插件所消费的全部 hook，防止此类「宿主 hook 集不完整」回归。
- 不改动 `mainLoop` 逻辑、插件逻辑或数据库结构。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `auto-chat-core`: 新增一条「mainLoop hook 接口契约完整性」requirement——明确 `jobDetailIsGetFromRecommendList`、`jobMarkedAsNotSuit` 等 hook 属宿主必备接口，宿主（CLI 入口与 UI worker）MUST 完整定义，插件注册与 hook 调用不得因缺失而抛错。

## Impact

- **代码**：仅 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs`（新增两行 hook 定义）。
- **行为**：修复后 `pnpm start` 能正常完成插件注册并进入 `mainLoop`；SqlitePlugin 在 CLI 下与 UI worker 一致地记录职位详情与「标记不合适」事件。
- **风险**：极低——只补齐宿主本应提供的 hook；`mainLoop` 中 `jobMarkedAsNotSuit.promise` 的 12 处调用（无可选链）也因此不再有潜在崩溃风险。
- **backlog**：完成归档后回填 `openspec/KNOWN-ISSUES.md` 中 KI-1 的状态为 `FIXED` 并填关联变更。
