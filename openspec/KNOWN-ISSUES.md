# 已知问题 / 待修复清单（Known Issues）

> 本清单记录**已核实的代码侧缺陷**，供后续以 OpenSpec 变更（`/opsx:propose`）逐个修复。
> 这些是代码对**意图行为**的偏离，`openspec/specs/` 描述的意图行为本身正确，无需因此改动。
>
> - 核实日期：2026-07-18
> - 核实基线：`c4ebdb0`（审计期）→ 已在当前工作分支源码复核，问题依旧存在
> - 来源：DeepWiki 快照勘误审计（见 `changes/archive/2026-07-18-baseline-project-state/reference-deepwiki-5921a97.md` 相关历史）

## 状态图例

`OPEN` 未修复 · `IN-PROGRESS` 修复中（关联变更）· `FIXED` 已修复（关联归档变更）

---

## 代码缺陷

| ID | 严重度 | 摘要 | 状态 | 关联变更 |
|----|--------|------|------|----------|
| KI-1 | 🔴 高 | CLI `pnpm start` 插件注册即崩溃 | OPEN | — |
| KI-2 | 🟠 中高 | block-set 键身份不一致，去重可能失效 | OPEN | — |
| KI-3 | 🟡 中低 | dingtalk-plugin 幽灵依赖 dayjs | OPEN | — |
| KI-4 | 🟡 低 | 更新轮询间隔疑似笔误 | OPEN | — |
| KI-5 | 🟢 低 | error 日志被误标为 `[warn]` | OPEN | — |

---

### KI-1 · CLI `pnpm start` 插件注册即崩溃 🔴

- **位置**：`packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:49-65`；`packages/sqlite-plugin/src/index.ts:216,239`
- **问题**：CLI 的 `hooks` 对象未定义 `jobDetailIsGetFromRecommendList` 与 `jobMarkedAsNotSuit`，但 `initPlugins(hooks)`（`main.mjs:65`，在 `mainLoop` 之前）会调用 `SqlitePlugin.apply(hooks)`，其中 `hooks.jobDetailIsGetFromRecommendList.tapPromise(...)` 对 `undefined` 取属性 → 立即抛 `TypeError`。此二 hook 仅在 UI worker（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:111,114`）定义。
- **影响**：文档标称的主 CLI 入口 `pnpm start` 一启动即崩，daemon 陷入重启死循环。纯 CLI 用法当前不可用。
- **修复方向**：在 CLI `main.mjs` 的 `hooks` 中补齐这两个 hook 定义（与 UI worker 对齐的 `AsyncSeriesHook`），或让 `SqlitePlugin.apply()` 对缺失 hook 做可选链/存在性守卫。

### KI-2 · block-set 键身份不一致，去重可能失效 🟠

- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs`
  - 读侧（检查）：`:1013-1014` 用 `it.encryptBossId`
  - 写侧（运行期写入）：`:1199`（`blockBossNotActive`）、`:1492`、`:1564`（`blockBossNotNewChat`）均写 `targetJobData.jobInfo.encryptUserId`
  - `:1484` 把 `blockBossNotActive`（存 user/boss id）并入对岗位 id `encryptId` 的 `.includes` 判定，键域进一步混淆
  - DB 启动播种：`packages/sqlite-plugin/src/index.ts:206,210` 刻意转成 `encryptBossId`，与读侧一致
- **问题**：读侧与 DB 播种用 `encryptBossId`，运行期写侧用 `encryptUserId`。若 `encryptUserId !== encryptBossId`，本轮刚拉黑的 boss 在后续列表判定中不被识别。
- **影响**：去重失效 → 对同一 boss 重复开聊 / 重复处理。
- **佐证**：DB 播种与读侧的 canonical key 均为 `encryptBossId`，`openspec/specs` 的去重意图亦以此为准；写侧的 `encryptUserId` 应统一为 `encryptBossId`。
- **修复方向**：将三处写入统一为 `encryptBossId`；厘清 `:1484` 处 block-set 与岗位 id 的键域，避免跨域 `.includes`。

### KI-3 · dingtalk-plugin 幽灵依赖 dayjs 🟡

- **位置**：`packages/dingtalk-plugin/index.mjs:2,17,27`（`import dayjs`）；`packages/dingtalk-plugin/package.json`（`dependencies: {}`）
- **问题**：运行期使用 `dayjs` 却未在本包 `package.json` 声明，仅靠根依赖 `dayjs@^1.11.10` + `.npmrc` 的 `node-linker=hoisted` 提升才能解析。
- **影响**：严格 / 隔离 linker（非 hoisted）下模块解析断裂。
- **修复方向**：在 `packages/dingtalk-plugin/package.json` 显式声明 `dayjs` 依赖。

### KI-4 · 更新轮询间隔疑似笔误 🟡

- **位置**：`packages/ui/src/renderer/src/store/index.ts:19`
- **问题**：`setInterval(checkUpdate, 30 * 30 * 1000)` = 900000ms（15 分钟）；`30 * 30` 写法反常，疑似 `30 * 60 * 1000`（30 分钟）之误。
- **影响**：更新检查频率与预期不符（行为偏差，非崩溃）。
- **修复方向**：确认预期间隔后修正表达式；如确为 30 分钟则改 `30 * 60 * 1000`。

### KI-5 · error 日志被误标为 `[warn]` 🟢

- **位置**：`packages/ui/src/main/utils/overrideConsole.ts:60`
- **问题**：`console.error` 覆写的 `lineHead` 标签写成 `[warn]`（复制自 warn 分支未改），写入 `errorFileStream` 的每行都被标为 warn。
- **影响**：`error.log` 行标签错误，误导排障（日志内容/去向正确，仅标签错）。
- **修复方向**：把该行标签改为 `[error]`。

---

## 低优先级备查（边角项）

- **死代码 `getExecutableFileVersion`**：`packages/utils/windows-only/file.mjs:3-25`（`wmic ... get Version`），全仓无引用者；`windows-only/` 目录唯一文件。可考虑删除。
- **微型 helper `legacy-path`**：`packages/utils/legacy-path.mjs` 的 `get__dirname` 被 CLI 与核心包 import（在用，非死代码），仅未写入现状文档，列此备查。
