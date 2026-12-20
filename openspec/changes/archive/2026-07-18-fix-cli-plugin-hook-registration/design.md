## Context

CLI 与 UI worker 是 `mainLoop` 的两个宿主，各自构造 `hooks` 对象并注册插件后调用 `mainLoop(hooks)`。UI worker 定义了完整 hook 集（含 `jobDetailIsGetFromRecommendList`、`jobMarkedAsNotSuit`），而 CLI `main.mjs` 的 `hooks` 遗漏了这两个。`SqlitePlugin.apply()` 无条件 tap 这两个 hook，故在 CLI 下于注册期（`mainLoop` 之前）即抛 `TypeError`。

- 根因位置：`packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:49-64`（hooks 定义缺失）
- 崩溃点：`packages/sqlite-plugin/src/index.ts:216`、`:239`（无可选链 tap）
- 权威签名来源：`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:111,114`

## Goals / Non-Goals

**Goals:**
- 让 `pnpm start`（CLI）恢复可用：插件注册不崩溃、正常进入 `mainLoop`。
- CLI 下 SqlitePlugin 与 UI worker 一致地记录职位详情、「标记不合适」事件。
- 建立防回归的接口契约（spec）。

**Non-Goals:**
- 不改 `mainLoop`、插件或 DB 结构。
- 不统一 CLI 与 UI 之间其它有意的 hook 差异（如 CLI 无 `cookieWillSet` 异步化、CLI 独有 `daemonInitialized`）。
- 不在本变更内顺带修其它 KI 项。

## Decisions

**决策：在 CLI `main.mjs` 补齐两个 hook，签名对齐 UI worker。**
- `jobDetailIsGetFromRecommendList: new AsyncSeriesHook(['userInfo'])`
- `jobMarkedAsNotSuit: new AsyncSeriesHook(['positionInfoDetail', 'markDetail'])`
- 理由：宿主本就应提供 `mainLoop` 与插件所需的完整 hook 集；对齐 UI worker 是唯一自洽来源，且使 CLI/UI 行为一致。

**备选方案（放弃）：**
- *在 `SqlitePlugin.apply()` 内对每个 hook 做可选链/存在性守卫*——放弃：会静默吞掉「宿主 hook 集不完整」的真实契约问题，且 `mainLoop` 里 `jobMarkedAsNotSuit.promise` 12 处无可选链调用仍会在调用期崩，治标不治本。
- *给 `mainLoop` 所有 hook 调用加可选链*——放弃：改动面大、掩盖契约，且不解决插件注册期崩溃。

## Risks / Trade-offs

- [补齐 hook 后，CLI 下 SqlitePlugin 会真正开始写职位详情/标记记录，行为较此前「崩溃」有实质变化] → 这正是修复目标；与 UI worker 行为一致，DB 结构不变，无迁移风险。
- [仅对齐这两个 hook，是否还有其它宿主/插件 hook 缺口] → 已核对：CLI 相对 UI worker 仅缺这两个（其余差异为有意）；新增的契约 requirement 覆盖未来回归。

## Migration Plan

- 无数据迁移。改动为纯代码新增两行 hook 定义。
- 回滚：还原 `main.mjs` 两行即可。
- 验证：以 CLI 方式启动（`pnpm start:bare` 或 `pnpm start`），确认不再于插件注册期抛 `TypeError` 并进入 `mainLoop`。
