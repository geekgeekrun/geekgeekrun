# DeepWiki 快照勘误审计（geekgeekrun-deepwiki.md vs 代码）

> 审计对象：[`docs/geekgeekrun-deepwiki.md`](./geekgeekrun-deepwiki.md)（DeepWiki 全站快照）
> 对照代码基线：`c4ebdb0`（复核时代码未变，`c4ebdb0..HEAD` 仅改 `docs/`、`openspec/`、`.claude/`，无源码改动）
> 审计时间：2026-07-17（初版）；2026-07-17 复核补充第「三」节
> 方法：按 11 章子系统拆分，逐节将文档论断与源码逐项核对，证据同时给出「文档行号」与「代码 file:line」。

## 总体结论

文档**整体可信度较高**——实体 / 枚举 / 列名 / 版本号 / 配置文件清单等绝大多数具体事实与代码一致。但存在四类系统性问题：

1. **有两个子系统整章描述的是遗留/改名前的代码路径**——§2.2 IPC / worker 通信，以及 §2.5「浏览器与依赖下载」的 Code Components（`CHECK_AND_DOWNLOAD_DEPENDENCIES`，见第三节 C1）。
2. **行号系统性漂移**——文档引用的 `index.mjs`、`ipc/index.ts` 行号普遍对不上当前代码，表明 DeepWiki 基于**比 `c4ebdb0` 更早的提交**生成。
3. **文档内部自相矛盾**——ER 图 vs 表格、§3.2 vs §3.3。
4. **多处有意义的遗漏**，尤其是 LLM 提醒管线、配置回退机制、CI/构建。

> **用途提示**：本快照适合当**背景参考**，不宜当权威规范直接喂给 OpenSpec。做 `openspec/specs/` 基线时，下列高风险章节（§2.2 IPC、§3.2 过滤流水线、§4.2 LLM 管线）应以代码为准重新梳理。

---

## 一、矛盾（文档与代码打架）

### 🔴 高

| # | 问题 | 文档 | 代码实际 |
|---|------|------|----------|
| H1 | **Worker 通信机制描述错误**（§2.2）。文档称 worker 用 `stdio:['inherit'×3,'pipe','ipc']` + fd:3 上的 JSONStream 通信 | 行 1396-1434；mermaid 1262-1284 | Electron worker 由 `packages/pm/daemon.js:257` 以 `stdio:['ignore','pipe','pipe']` 拉起，经 **TCP/命名管道 socket + split2（JSONL）** 通信（`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:21-131`，worker 调用 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:82,178,186`）。文档描述的 fd:3/JSONStream 是**遗留独立 daemon** `packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs:24`，不在 UI worker 流程内。该 worker 文件中 `pipeWriteRegardlessError` 已被注释（`index.ts:8`） |
| H2 | **Chrome 版本号错误**（§2.5，全节反复出现） | 行 1991/2019/2062/2106，值 `132.0.6834.159`，引用 `constant.ts:24` | `packages/ui/src/common/constant.ts:2` 实为 `EXPECT_CHROMIUM_BUILD_ID = '139.0.7258.154'`；值（139.x 非 132.x）与行号（`:2` 非 `:24`）均错，并污染整张「Supported Browsers」推荐表 |

### 🟠 中（会误导的事实性错误）

- **GtagPlugin 注册位置**。文档说在 CLI `main.mjs:38-41` 注册（行 2256-2294）；实际 `main.mjs:38-41` 只注册 `DingtalkPlugin` + `SqlitePlugin`，`GtagPlugin.apply` 仅在 UI 进程 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:44`。文档把**两个不同入口的插件 / hook 集混为一谈**（另见遗漏项）。
- **`jobMarkedAsNotSuit` hook 归属**。GtagPlugin 事件表（行 2350）依赖它，但生命周期表（行 2302-2313，引用 `main.mjs:48-64`）里没有——它只存在于 UI 变体 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:114`。两张表描述了两套未言明的 hook 集。
- **开聊按钮选择器**。文档 `.start-chat-btn`（行 2774）；实际 `packages/geek-auto-start-chat-with-boss/index.mjs:1524` 为 `.job-detail-box .op-btn.op-btn-chat`（按钮文案匹配「立即沟通」，`index.mjs:1490-1491,1521`），仓库中不存在 `.start-chat-btn`。
- **Boss 活跃度字段**。文档 `bossInfo.lastActiveStatus`（行 2768）；实际 `index.mjs:1420-1428` 用 `targetJobData.bossInfo.activeTimeDesc`（经 `constant.mjs:1-3` 的 `activeDescList` 映射）。
- **过滤流水线短路 vs 收集**。§3.2（行 3239-3311、3421-3425）把「Boss 活跃度」画成短路级联的**最终关卡**；实际 `index.mjs:1410-1475` 先把所有失败原因收进 `notSuitReasonIdToStrategyMap`（顺序：companyName→active→city→workExp→jobDetail→salary），再按策略优先级执行（`MARK_AS_NOT_SUIT_ON_BOSS` → `_ON_LOCAL` → `NO_OP`）。§3.3「Mark Decision Tree」（行 3645-3684）反而画对了 → **文档内部矛盾**。
- **每字段正则逻辑**。文档（行 4318-4323）称 Job Name=SOME、Job Type=EVERY 每字段独立；实际 `index.mjs:452-482`（`testIfJobTitleOrDescriptionSuit`）是**全局单一** `jobDetailRegExpMatchLogic`（EVERY/SOME 两值之一）统一应用于 jobName/positionName/postDescription。
- **无效薪资处理**。文档（行 3279）`Invalid → MarkNotSuit`；实际 `index.mjs:952-957` 把无法解析薪资（兼职/日结/实习）的岗位无条件加入 `blockJobNotSuit`（静默跳过），不做 not-suit 标记。
- **简历持久化路径**。文档说走 storage 文件夹（`read/write-storage-file`，行 5117-5137，引用 `initPublicIpc.ts:68-76`）；实际 `ResumeEditor/index.vue:431,437` 调专用通道 `save/fetch-resume-content`，处理器（`ipc/index.ts:447,465-468,484,488`）用 `writeConfigFile/readConfigFile` 写入 **config 文件夹**；worker 亦经 `readConfigFile`（`boss-operation.ts:148`）读取。
- **数据库 ER 图 vs 实体**（§8）。`JobHireStatusRecord` 图标 `int id PK`（行 6324），实体主键实为 `@PrimaryColumn() encryptJobId`（`JobHireStatusRecord.ts:7-8`）；`LlmModelUsageRecord` 图标 `modelName`/`createdAt`（行 6332/6335），实为 `model`（`:14`）/`requestStartTime`（`:47`）/`requestEndTime`（`:52`）。图与文档自身表格（行 6846/6875/6879）也不一致。此外两张 ER 图断言 `ChatMessageRecord`↔`LlmModelUsageRecord` 关系（行 1608/6250）及 `ChatStartupLog`→`ChatMessageRecord` FK（行 1607），代码中并无对应外键。
- **打包目标**。文档 §1.2 称 DEB/RPM（行 579）；实际 `packages/ui/scripts/vars/os.mjs:9-13` 仅 `linux:['deb']`（`darwin:['dmg']`、`win32:['nsis']`）。文档 §10.3（行 9198）自己又写「deb for Linux」→ 内部矛盾。`electron-builder.yml:37-40` 也不含 target 声明。
- **发布脚本推送方式**。文档 `git push --follow-tags`（行 8482）；实际 `packages/ui/scripts/steps/release-version.mjs:10` 为 `git push origin ${tagName}`。
- **stop 处理器**。文档说 kill `subProcessOfPuppeteer`（行 1310，`ipc/index.ts:432-442`）；实际 `ipc/index.ts:218-243` 发 socket `{type:'stop-worker'}` 给 daemon，由 `daemon.js:366-402` 杀 worker，路径中无 `subProcessOfPuppeteer`。
- **公共 IPC 处理器位置**。文档把 `fetch-config-file-content`/`read-storage-file`/`write-storage-file` 放在 `ipc/index.ts`（行 1301-1304）；实际注册在 `packages/ui/src/main/utils/initPublicIpc.ts`（`:116-129`/`:68-71`/`:73-76`）。IPC 注册表行号整体相对当前代码偏移，疑似描述旧版。
- **自动重启决策位置**。文档归于 `run-common.ts:36-43`（行 1913）；实际该处只设置 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 环境变量，真正的重启机制在 `daemon.js:287-338`，且退出码 0 恒被加入不重启集合（`daemon.js:249`）。

### 🟡 低（命名 / 局部 / 行号）

- 枚举名 `MsgStatus.READ`（行 4525）实为 `HAS_READ = 2`（`types.ts:5-10`，用于 `index.ts:511,617`）。
- 聊天列表属性：文档 `.__vue__.list$`（行 4491）、`.__vue__.$store.state.chatList`（行 4667）；实际 `index.ts:496-499` 读 `.main-wrap .chat-user` 的 `.__vue__.list`（`list$` 仅用于消息记录 `index.ts:607`）。
- AnonymizeUa 说「随机化 UA」（行 5847/5862）；实际 patch 是剥离 `HeadlessChrome/` 标记（`patches/puppeteer-extra-plugin-anonymize-ua@2.4.6.patch:17-25`）。
- laodeng `Function.prototype.toString` 说返回 `[native code]`（行 2397）；实际返回 WeakMap 中注册的原函数真实源码（`packages/laodeng/index.js:30-39,74`）。
- release 类型只列 patch/minor/major（行 8472）；实际 7 种，默认 `prerelease`（`release-new-version.mjs:5-13`）。
- 依赖图箭头 `PM --> UI`（行 8864）方向反了；实际 ui→pm（`packages/ui/package.json:30`）。
- Node「20.16.0 打包进 Electron」（行 605）；20.16.0 是 Volta 工具链版本，Electron 39.2.7 自带 Node 22.x。
- daemon SIGTERM 处理器引用 `daemon.js:25`（行 1951）；实际 `daemon.js:487-496`（SIGINT `:498-507`）。
- 贯穿 §3 的 `index.mjs` 行号漂移（当前文件 1773 行）：`mainLoop` 文档 1307-1445 → 实际 1697-1742；`markJobAsNotSuitInRecommendPage` 文档 277-410 → 实际 317-450；blocking sets 文档 273-275 → 实际 313-315 等。

---

## 二、遗漏（代码有、文档无）

### LLM 提醒管线（最大遗漏）
- 真正的编排文件 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts` 未被 §4.2 覆盖：**加权随机选 provider**（`pickLlmConfigFromList:30-58`，serveWeight 池、clamp 1-100、单项自动启用）+ **多模型故障转移**（`blockModelSet` 重试，失败抛 `CANNOT_FIND_A_USABLE_MODEL` → 退出码 `LLM_UNAVAILABLE`，`index.ts:800-809`）。
- 提示词占位符 `__REPLACE_REAL_RESUME_HERE__`（`RESUME_PLACEHOLDER`，`boss-operation.ts:62-106`）未点名；实际 `defaultPromptMap` 有**两个模板**——`auto-reminder-resume-system-message-template.md`（rechat）与 `auto-reminder-open-message-template.md`（open），文档只提 rechat。缺占位符抛 `RESUME_PLACEHOLDER_NOT_EXIST`。
- **开场白分支**（`openContentSource`/`constantOpenContent`，`index.ts:92-107,633-648`，枚举 `OPEN_CONTENT_SOURCE`）整条路径缺失；§4.2「Content Source Selection」图只画了 rechat 分支。
- 第 5 个 LLM 预设 `free.v36.cm`（GPT-4o mini，`gpt-4o-mini`，`https://free.v36.cm/v1`，`LlmConfig/index.vue:421-430`）未列。
- `boss.json:27` 遗留字段 `autoReminder.geminiApiKey` 未文档化（worker 不读取）。

### 自动开聊
- `common-job-condition-config.json` 的**每字段回退机制**（`fieldsForUseCommonConfig.*` 决定 city/salary/三条正则/expectCompanies 等筛选项的真实来源，`index.mjs:116-224`）。
- **行业过滤豁免文件** `internal-config/job-filter-industry-filter-exemption-20241002.json` + `sel-industry-<index>` 索引映射（`index.mjs:61-76,615-641`；行业列表上限 0-3 项实为 `combineCalculator.mjs:71,116` 的 `combineWithZero(industryList, 0, 3)`）。
- `expectJobRegExpStr` 遗留回退（三条正则为空时复制到全部，`index.mjs:133,214-224`）。
- 每日限额 **1 小时冷却**（`STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT` 时 sleep 3600s，`index.mjs:1653-1659`）。
- `PAGE_JUMPED_TO_CHAT_PAGE` 成功路径（解析失败但已跳转 `/web/geek/chat` 视为成功，`index.mjs:1546-1553,1637-1641`）。
- 多个 `*NotMatchStrategy`/scope 配置字段（`expectSalaryNotMatchStrategy` `index.mjs:165`、`expectWorkExpNotMatchStrategy` `index.mjs:182`、`blockCompanyNameRegMatchStrategy` `index.mjs:302` 等）未进 §3.5 表单模型。
- `NO_OP` 门控的列表级预屏蔽（仅当策略为 NO_OP 时按 cityName 预加入 `blockJobNotSuit`，`index.mjs:958-980`）；`STATIC_COMBINE`/`isSkipEmptyConditionForCombineRecommendJobFilter` 运行时效果（`index.mjs:129-132,822-870`）。

### 架构 / 构建 / CI
- CI 工作流 `.github/workflows/release-ui.yml` 完全未文档化（`ui-v*` tag 触发、runner `windows-2022`/`macos-15-intel`/`macos-15`/`ubuntu-22.04`、`PUPPETEER_SKIP_DOWNLOAD=true`、gtag secrets、`prerelease:true`）；其 `ubuntu-22.04` 与文档「Ubuntu 20.04」（行 579）冲突。
- 自动更新配置指向**占位 URL** `https://example.com/auto-updates`（`electron-builder.yml:42-44`）+ `dev-app-update.yml` + `electron-updater` 依赖。
- 未提及的构建脚本 `build:unpack`/`build:mac`/`build:linux`（`packages/ui/package.json:19-22`）；`npmRebuild:false`（`electron-builder.yml:41`，正是需要独立 `run-build-sqlite-plugin.mjs` 预构建的原因）。
- daemon 就绪握手 + 端口回退（`launch-daemon.ts:24-92`，等待 fd:3 上的 `DAEMON_READY`/`DAEMON_FATAL`）；**两层重启**——daemon 崩溃重启 2000ms + `restartCount`（`daemon.js:308-325`）vs worker 浏览器重启 5000ms `rerunInterval`（`index.ts:30-37`），文档只给了 5000ms 并混淆两层。
- `GEEKGEEKRUN_PROCESS_ROLE`（`main/index.ts:86` 设 `'ui'`，`run-common.ts:65` 据此决定 worker-exited 时是否 `process.exit(0)`）；渲染进程 2s 轮询 `get-task-manager-list`（`store/index.ts:23-34`）。
- 执行模式表（行 956-963）漏内部 worker 模式 `geekAutoStartWithBossMain`/`readNoReplyAutoReminderMain` 与登录页模式（`main/index.ts:31-59`）。
- 两个 patch 文件行为：`find-chrome-bin` patch 把 `forEach` 改为 `for…break` 使 Win32 返回**最高优先级**的 Chrome；`anonymize-ua` patch 加 `onBrowser` 使已开页面也应用匿名 UA。
- `CookieInvalidHandlePlugin`（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:46`）、laodeng `onBrowser` hook（`index.js:143-148`）、以及 `main.mjs:48-64` 中多个生命周期 hook（`pageLoaded`/`cookieWillSet`/`newChatWillStartup`/`noPositionFoundForCurrentJob` 等）未进 hook 参考表。
- 用户浏览器检测强制最低大版本 = `EXPECT major + 1`（即 Chrome ≥ 140，`DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:134-139`）。

### 数据 / UI
- §2.3「Data View Entities」表漏 `VCompanyLibrary`（实际 5 个视图，`sqlite-plugin/src/index.ts:18,66`）；「Baseline Schema Tables」（行 1781-1788）漏 `boss_active_status_record`（`migrations/1000000000000-Init.ts:11`，实际 13 表列了 12）。
- `BrowserAutoFind` 页面/路由 `/browserAutoFind`（`router/index.ts:27-33`）未文档化。
- 过滤 UI 组件 `AnyCombineBossRecommendFilter`/`StaticCombineBossRecommendFilter`/`JobSourceDragOrderer` 未进 §9。
- 路由 `/readNoReplyReminderLlmMock`、`/commonJobConditionConfig`（`router/index.ts:55-68`）未进 §9.1 路由表。

---

## 三、复核补充（2026-07-17 二次复核发现，初版审计遗漏）

> 说明：初版审计对 §2.2 IPC、§3.2 过滤、§4.2 LLM 已充分覆盖，但**漏审了 deepwiki §1.4 / §2.5「浏览器与依赖下载」整块**。以下均已在当前代码逐条复核（部分为作者亲验）。

### 新增矛盾

| # | 问题 | 文档 | 代码实际 |
|---|------|------|----------|
| C1 🔴 | **下载依赖流程整块名称错误**（§2.5「Code Components」）。文档反复用 `CHECK_AND_DOWNLOAD_DEPENDENCIES` 流程 / `checkAndDownloadDependenciesForInit()` 函数 / `--mode CHECK_AND_DOWNLOAD_DEPENDENCIES` | 行 609/618/649/686/725/737/760/766/768/772-774/801，路径 `flow/CHECK_AND_DOWNLOAD_DEPENDENCIES/index.ts` | 目录为 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/`，函数 `downloadDependenciesForInit()`（`DOWNLOAD_DEPENDENCIES/index.ts:12`），mode 为 `downloadDependenciesForInit`（`main/index.ts:38-41`，`browserDownloadProgressWindow.ts:66-67` 以 `--mode=downloadDependenciesForInit` 拉起）。全仓库 grep 无 `CHECK_AND_DOWNLOAD_DEPENDENCIES` —— §2.5 整节引的是不存在的文件（性质同 H1 遗留章节） |
| C2 🟠 | **下载超时值错误且自相矛盾** | 行 773「5000ms / 5 秒无进度即 reject」 | `DOWNLOAD_DEPENDENCIES/index.ts:50-53` 为 `10*1000`（10 秒，reject `PROGRESS_NOT_CHANGED_TOO_LONG`）；deepwiki 行 2129 自己又写「10 seconds」→ 内部矛盾 |
| C3 🟠 | **进度节流间隔错误** | 行 772「throttleProgressTimer 限制 2500ms 一次」 | `DOWNLOAD_DEPENDENCIES/index.ts:74-76` 为 `500`（500ms） |
| C4 🟠 | **运行时数据目录位置错误** | 行 778「`%APPDATA%\GeekGeekRun`（Electron userData）」 | `runtime-file-utils.mjs:24` 为 `path.join(os.homedir(), '.geekgeekrun')`（config/storage 均在 `~/.geekgeekrun/` 下）；`main/constant.ts:4`、`browser-history.ts:13`、`overrideConsole.ts:11` 同根 |
| C5 🟠 | **运行库文件名错误** | 行 786「`database.sqlite`」 | 运行库为 `~/.geekgeekrun/storage/public.db`（`runtime-file-utils.mjs:253-254` `getPublicDbFilePath()`，`run-core-of-geek-auto-start-chat-with-boss/main.mjs:40` 消费）；`database.sqlite` 仅出现在 `.gitignore`（开发/typeorm 临时库） |
| C6 🟡 | **年包薪资公式不完整** | 行 3382「ANNUAL_PACKAGE = `high*month/10`」 | `index.mjs:997-1007` 对 **low 与 high 都** 乘 `salaryDataMonth/10`（`salaryDataMonth = salaryData.month || 12`，缺「X薪」时默认 12），再 `hasIntersection` 取交集；文档丢了 low 边界与 `||12` 默认 |

### 新增遗漏

- **O1** 浏览器启动参数：`mainLoop` 以 `headless:false` / `ignoreHTTPSErrors:true` / 固定视口 `{width:1440, height:900-140=760}` 启动（`index.mjs:1702-1709`），文档未覆盖。
- **O2** sage-time 输入清洗与关闭规则：`sageTimeOpTimes` 非法或 `<1`→100、`sageTimePauseMinute` 非法或 `<0`→15，且 `pauseMinute===0` **强制关闭** sage 模式（`sage-time.mjs:9-21`）；文档只提默认值 100/15，未提 0-关闭与清洗。
- **O3** `recentMessageQuantityForLlm` 的 `[8,20]` clamp **只在渲染层**（`ReadNoReplyReminder.vue:412-418`）；worker 侧原样 `?? 8` 不 clamp（`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:54-55`）。deepwiki 行 5374 声称「clamped to [8,20]，引 boss.json:29」与实际有偏差（越界的持久化值会被 worker 原样使用）。
- **O4** 过滤耗尽 / 换源重试延时：`CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION` sleep 25s 后切下一过滤组合（`index.mjs:1649-1651`）；末源耗尽后随机 20-50s、回 `/web/geek/jobs`、重置到 source 0（`index.mjs:1683-1688`）；换源之间随机 10-25s（`index.mjs:1691`）。均未文档化。

> C4/C5 之所以此前漏网：初版「附」节的「`~/.geekgeekrun` 配置/存储清单与代码一致」核对的是 §7 文件清单，未覆盖 §1.4 的 `%APPDATA%\GeekGeekRun` + `database.sqlite` 说法——恰是冲突所在。

---

## 附：已核对为准确的部分（无需改动）

工作区包名与包间依赖、版本号（Electron 39.2.7 / Pinia ^3.0.2 / Element Plus ^2.8.4 / Vue ^3.4.15 / puppeteer 24.19.0 / stealth 2.11.2 / better-sqlite3 12.6.2 / typeorm 0.3.28 / tapable ^2.2.1）、pnpm engine `>=8.15.9 <9.0.0`、GA4 Measurement Protocol 分析、`.npmrc` 镜像与 `node-linker=hoisted`、退出码（`LOGIN_STATUS_INVALID=82`/`PUPPETEER_IS_NOT_EXECUTABLE=85`、`AUTO_CHAT_ERROR_EXIT_CODE` 81-85）、`sqlite-plugin/src/enums.ts` 各枚举值、6 个迁移文件名与用途、`getBossInfoIfIsEqual` 等变更检测字段、5 个视图实体的 JOIN 结构、路由表 §9.1 主体、MainLayout 导航分组、`~/.geekgeekrun` 配置/存储文件清单与 §7 函数行号、cookie 采集流程（§5）、`checkCookieListFormat`、GPT 请求参数（temperature 0.1 / max_tokens 100）、`resumeContentEnoughDetect >800 字符`、sage-time 默认值（100/15/enabled）等——均与代码一致。

> 两个无源码包 `packages/boss-auto-browse-and-chat`、`packages/run-core-of-boss-auto-browse` 仅含 `node_modules/`，被 pnpm `packages/*` glob 跳过；文档未声称其存在，故无矛盾。
