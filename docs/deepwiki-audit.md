# DeepWiki 快照勘误审计（已折叠归档）

> 审计对象：[`docs/geekgeekrun-deepwiki.md`](./geekgeekrun-deepwiki.md)（DeepWiki 全站快照）
> 对照代码基线：`c4ebdb0`（审计期间源码零改动）

> **⚠️ 2026-07-18 归档说明（本文件已折叠完毕）**：经 11 轮审计得出的**全部「矛盾」类与「遗漏」类勘误均已按代码为准落实进 [`geekgeekrun-deepwiki.md`](./geekgeekrun-deepwiki.md)**（矛盾修正：commit `ba6ccc6`；遗漏补充：commit `171d4a0`），并已从本文件删除。折叠时每条都重新对代码 `file:line` 复核，并纠正了数处 deepwiki 本已正确、审计却误报为遗漏/冲突的 over-report（如 K4 laodeng primary dep、被误称「unique」的 `LlmModelUsageRecord` 复合索引、被误称「所有非 Init 迁移都 drop/rebuild 视图」而实际 `AddJobHireStatusTable` 不触视图、以及 K-fix1~4 记录的 deepwiki 本已覆盖项）。
> 本文件现**仅保留三类未折叠内容**：① 经判断**不宜写入现状文档的代码侧真实 bug**（改文档解决不了，供修复参考）；② 少数**刻意未折叠的边角项**（死代码 / 微型 helper）；③ **已核对为准确、无需改动的部分**附录。
> **完整审计过程**（11 轮逐条冲突/遗漏发现、over-report 更正、各轮收敛判断）见 git 历史（本文件此前各版本）。

---

## 一、代码侧真实 bug（非文档问题，未折叠，供修复参考）

> 以下均为**代码缺陷**而非文档失真，无法通过改文档解决，故保留以待修复。

- **`overrideConsole.ts` 的 error 日志被误标为 warn**：`overrideConsole.ts:60` 的 `console.error` 覆写把行首标签写成 `[warn]`（复制自 warn 分支），导致 `error.log` 每行都被标为 warn。
- **block-set 键身份不一致（去重可能失效）**：**检查侧**用列表项 `encryptBossId`（`index.mjs:1013-1014`），**运行期写入侧**却用详情 `encryptUserId`（`:1199` 写 `blockBossNotActive`、`:1492`/`:1564` 写 `blockBossNotNewChat`），而 DB 启动播种刻意转成 `encryptBossId`（`sqlite-plugin/src/index.ts:206,210`）与检查侧一致——若 `encryptUserId !== encryptBossId`，本轮刚拉黑的 boss 在后续列表判定中不会被识别，去重失效。另 `:1484` 把 `blockBossNotActive`（存 user/boss id）并入对岗位 id `encryptId` 的 `.includes` 判定，键域进一步混淆。
- **CLI `pnpm start` 会在插件注册阶段崩溃**：`SqlitePlugin.apply()` 在 `sqlite-plugin/src/index.ts:216` tap `hooks.jobDetailIsGetFromRecommendList`（及 `:239` `hooks.jobMarkedAsNotSuit`），但 CLI 的 `run-core-of-geek-auto-start-chat-with-boss/main.mjs:48-64` hooks 对象**未定义这两个 hook**，而 `initPlugins(hooks)` 在 `:65` 于 `mainLoop` 之前调用——`undefined.tapPromise` 立即抛 TypeError。此二 hook 仅在 UI worker `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:111,114` 定义。
- **`dingtalk-plugin` 运行期用 `dayjs` 却未声明依赖**：`index.mjs:2,17,27` `import dayjs`，但 `dingtalk-plugin/package.json:12` `dependencies:{}` 为空，仅因根 `node-linker=hoisted` 从根依赖（`package.json:16`）提升 `dayjs` 才能解析；严格 / 隔离 linker 下会断裂。
- **更新轮询间隔疑似笔误**：`store/index.ts:19` 更新轮询 `setInterval(checkUpdate, 30 * 30 * 1000)` = 900000ms（15 分钟），字面**疑似把 `30 * 60 * 1000`（30 分钟）误写**（对比同文件 taskManager 的 2s 轮询）。

## 二、刻意未折叠的边角项

> 以下经判断价值过低（死代码 / 微型 helper），未写入现状文档，列此备查。

- **`utils/windows-only/file.mjs:3-25` 的 `getExecutableFileVersion`**（`wmic ... get Version`）为**死代码**——全仓（除 `node_modules`）无引用者；是 CLAUDE.md 点名的 `windows-only/` 目录唯一文件。
- **`utils/legacy-path.mjs` 的 `get__filename` / `get__dirname`**（ESM `__dirname` 垫片，CLI 消费）——微型 helper，deepwiki 零命中，未折叠。

---

## 附：已核对为准确的部分（无需改动）

工作区包名与包间依赖、版本号（Electron 39.2.7 / Pinia ^3.0.2 / Element Plus ^2.8.4 / Vue ^3.4.15 / puppeteer 24.19.0 / stealth 2.11.2 / better-sqlite3 12.6.2 / typeorm 0.3.28 / tapable ^2.2.1）、pnpm engine `>=8.15.9 <9.0.0`、GA4 Measurement Protocol 分析、`.npmrc` 镜像与 `node-linker=hoisted`、退出码（`LOGIN_STATUS_INVALID=82`/`PUPPETEER_IS_NOT_EXECUTABLE=85`、`AUTO_CHAT_ERROR_EXIT_CODE` 81-85）、`sqlite-plugin/src/enums.ts` 各枚举值、6 个迁移文件名与用途、`getBossInfoIfIsEqual` 等变更检测字段、5 个视图实体的 JOIN 结构、路由表 §9.1 主体、MainLayout 导航分组、`~/.geekgeekrun` 配置/存储文件清单与 §7 函数行号、cookie 采集流程（§5）、`checkCookieListFormat`、GPT 请求参数（temperature 0.1 / max_tokens 100）、`resumeContentEnoughDetect >800 字符`、sage-time 默认值（100/15/enabled）等——均与代码一致。

> 两个无源码包 `packages/boss-auto-browse-and-chat`、`packages/run-core-of-boss-auto-browse` 仅含 `node_modules/`，被 pnpm `packages/*` glob 跳过；文档未声称其存在，故无矛盾。
