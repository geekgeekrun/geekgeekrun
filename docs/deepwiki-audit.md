# DeepWiki 快照勘误审计（geekgeekrun-deepwiki.md vs 代码）

> 审计对象：[`docs/geekgeekrun-deepwiki.md`](./geekgeekrun-deepwiki.md)（DeepWiki 全站快照）
> 对照代码基线：`c4ebdb0`（复核时代码未变，`c4ebdb0..HEAD` 仅改 `docs/`、`openspec/`、`.claude/`，无源码改动）
> 审计时间：2026-07-17（初版）；2026-07-17 复核补充第「三」节；2026-07-17 三次复核补充第「四」节（多代理交叉核对）；2026-07-18 四次复核补充第「五」节（四代理分区独立核对，含对前文两处自身错误的更正）；2026-07-18 五次收敛复核补充第「六」节（最少着墨章节 + 未覆盖模块扫描，两代理均判「趋于收敛」）；2026-07-18 六次收敛复核补充第「七」节（四代理分区：leaf 包 / UI 渲染层 / sqlite·构建·CI / §1·§11·图表；含对 F1 一处自身措辞的更正，四代理均判「已收敛」）；2026-07-18 七次长尾深挖补充第「八」节（四代理：行锚完整性扫描 / 未覆盖源文件 / 高风险三章逐行 / 数据层字段级；确认行锚越 EOF 为系统性，新增 2 中等项）；2026-07-18 八次长尾深挖补充第「九」节（preload/构建配置自审 + 三代理：全 117 张 mermaid 图语义扫描 / 配置·提示词模板值 / 退出码全枚举·README 引用；新增 6 中等图表与退出码表错，配置模板确认全准）；2026-07-18 九次四代理分区复核补充第「十」节（含对前文自身三处 over-report 的更正 K-fix1/2/3——deepwiki 实已记录该逻辑——及 7 条全新长尾 K1–K7；四代理均判「已收敛」）；2026-07-18 十次两代理复核补充第「十一」节（§4.2 逐行 + 完整性批判；两代理独立互证同一新中等冲突 K10，另更正自身 over-report K-fix4，长尾 K11-K14；判定「可停止迭代」）
> 复核基线核验：`c4ebdb0..HEAD` 至今仅改 `docs/`、`openspec/`、`.claude/`、`.gitignore`、`CLAUDE.md`（均非源码），**源码零改动**（第 10 轮再次核验），故各节所有针对 `c4ebdb0` 的结论对当前 HEAD 仍成立。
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
- 提示词占位符 `__REPLACE_REAL_RESUME_HERE__`（`RESUME_PLACEHOLDER`，`boss-operation.ts:62-106`）未点名〔第十一节 K-fix4 更正：「未点名」不成立——deepwiki 行 433 已逐字点名该占位符；本条仍成立的部分是「只记 rechat/resume 模板、未提第二个 open 模板、未提 `RESUME_PLACEHOLDER_NOT_EXIST` 抛错」〕；实际 `defaultPromptMap` 有**两个模板**——`auto-reminder-resume-system-message-template.md`（rechat）与 `auto-reminder-open-message-template.md`（open），文档只提 rechat。缺占位符抛 `RESUME_PLACEHOLDER_NOT_EXIST`。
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

## 四、第三次复核补充（2026-07-17 三次复核，多代理交叉核对）

> 说明：本节为对前三节的**独立再核对**（基线仍为 `c4ebdb0`，源码零改动）。结论：第「一」节抽查 11 条重点冲突 **10 条完全属实**、第「三」节 C1–C6 全部属实、数据/构建/CI/patch 类 11 条全部属实——**前文冲突结论可信**。以下补充：(A) 前文自身两处描述性不精确；(B) 两份文档 + 前三节均漏掉的**新冲突**；(C) 均漏掉的**新遗漏**。

### A. 前文自身需修正的描述性不精确（不影响结论）

- **H1 措辞**：`daemon-main.mjs:24` 处只有 `fd:3` pipe + IPC channel（`stdio:['inherit','inherit','inherit','pipe','ipc']`），**JSONStream 不在该文件**（JSONStream 实际用于 `LAUNCH_BOSS_SITE/index.ts`、`OPEN_SETTING_WINDOW/ipc/index.ts`）。宜表述为「fd:3 pipe + IPC channel 的遗留独立 daemon」。核心结论成立。
- **C4/C5 包路径**：`runtime-file-utils.mjs` 的实际包路径是 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs`（`@geekgeekrun/geek-auto-start-chat-with-boss/...`），非前文写的 `packages/utils/`。内容结论准确。

### B. 新增矛盾（deepwiki 错，前三节亦漏）

| # | 问题 | 文档 | 代码实际 |
|---|------|------|----------|
| D1 🔴 | **实时截图特性已被禁用，deepwiki 仍当在用特性描述** | 行 1880（`worker-screenshot` 缓存）/ 行 8011「Real-time screenshot of the worker's browser window」 | `PeriodPushCurrentPageScreenshotPlugin` 在两个 worker 入口均被注释：`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:17,45`、`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:36,137`。worker 从不发 `worker-screenshot`，`get-status` 中 `screenshot` 恒为 null；渲染层 `TaskManager/Item.vue:8` 仍无条件 `<img :src="task.screenshot">`（坏图/死特性），`pm/daemon.js:172-183` 的截图缓存亦成死代码 |
| D2 🟠 | **CI 上传 `*.rpm` 与实际产物矛盾** | —（deepwiki §1.2 行 579 称 DEB/RPM，本审计一已记该错） | `release-ui.yml:129-130` linux 同时 glob `*.deb` 与 `*.rpm`，但 `scripts/vars/os.mjs:9-13` 仅构建 `deb`、`electron-builder.yml` 无 rpm target ⇒ `*.rpm` 永不匹配（死路径）。与前文 deepwiki「DEB/RPM」错误同源，发生在 CI 侧 |
| D3 🟠 | **仅 `electron-updater` 自更新未接线**（措辞见第「五」节更正 E-fix2：原文「自动更新未启用」不准确） | 前文仅指出占位 URL | `electron-updater ^6.1.7`（`package.json:36`）确无任何 import/调用，其占位 URL（`electron-builder.yml:42-44`）、`dev-app-update.yml` 均为死配置。**但**另有一条自定义「检查更新+横幅通知+手动下载外链」管线是完整接线可用的：`features/updater.ts:54-103`（拉 GitHub Releases API、`semver.gt`、剥 `ui-v` 前缀、按平台选 asset）→ IPC `check-update`（`ipc/index.ts:542-543`）→ 渲染层 `store/index.ts` 轮询 → `MainLayout/index.vue` 横幅 |

> 附带一处真实 bug（非文档问题，供修复参考）：`overrideConsole.ts:60` 的 `console.error` 覆写把行首标签写成 `[warn]`（复制自 warn 分支），导致 `error.log` 每行都被标为 warn。

### C. 新增遗漏（代码有实质逻辑、两份文档 + 前三节均无）

**CLI 自动开聊核心（`packages/geek-auto-start-chat-with-boss`）**
- 首次运行的**配置迁移**：`common-job-condition-config.json` 不存在时，把旧 `boss.json` 同名字段 + `target-company-list.json` 全量播种进 common 配置，并应用 `expectJobRegExpStr→三正则` 回退，最后给旧 `boss.json` 补写空 `fieldsForUseCommonConfig:{}`（`runtime-file-utils.mjs:45-120`）。前文只讲了运行期回退，未提这个启动迁移。〔第十节 K-fix1 更正〕本条对 deepwiki 的「未提」不成立：deepwiki §7 行 6109 已描述该启动迁移（「if the common config is missing, it attempts to extract these fields from an existing boss.json or target-company-list.json」，引 `:45-113`）；真正 deepwiki 仍未覆盖的只剩两处子细节——`expectJobRegExpStr→三正则` 回退（`:82-96`）与向旧 `boss.json` 补写空 `fieldsForUseCommonConfig:{}`（`:114-119`）。作为「前文（本审计各轮）未提启动迁移」的自省仍成立。
- **配置/存储文件自愈**：JSON 解析失败即 `unlinkSync` 删损坏文件、用默认内容重建（config 无默认则返回 null）（`runtime-file-utils.mjs:160-176,224-233`）——静默破坏性副作用。
- **not-suit 弹窗有序理由回退链**：每种 `MarkAsNotSuitReason` 在「不感兴趣」对话框有降级候选链（`index.mjs:353-414`）；提交后从 `negativefeedback/save.json` 的 POST body 解析**真正被点中的** `code` 回填 `extInfo` 落库（`:420-440`）；理由列表（`negativefeedback/reasons.json`）缓存到存储文件 `job-not-suit-reason-code-to-text-cache.json`（`:341-345`）。
- **开聊多轮确认与限额判定**：`剩\d+次沟通机会`+`blockLevel===0`→点 `sure-btn` 递归重试（`index.mjs:1585-1598`）；含`猎头`→点「继续」递归重试（`:1599-1611`）；每日限额触发条件为 `bizCode===1 && blockLevel===0 && (content==='今日沟通人数已达上限，请明天再试' || /明天再来/.test(content))`（`:1612-1623`）；其余未知返回抛 `STARTUP_CHAT_ERROR_WITH_UNKNOWN_ERROR`（`:1624-1628,1661-1663`）。
- **候选选择与翻页**：进详情谓词合并「白名单命中」与「为标记而进详情」两类目的（`getTempTargetJobIndexToCheckDetail`，`index.mjs:1011-1067`）；无限滚动以 `40+random(30)px` 滚轮翻页、`.page-jobs-main.__vue__.hasMore` 判底（`:1079-1105`）；动态挂载 `recommend/job/list.json`|`search/joblist.json` 请求拦截器做翻页同步后自摘除（`:903-932`）。
- **jobSource 归一化**：按 type 去重、跳过 `enabled=false`、`search` 展开 children 为 `{type:'search',keyword}` 并按 `type__keyword` 去重、全空兜底 `{type:'expect'}`（`index.mjs:236-279`）。
- **combineWithZero 的 `0=不限` 语义**：某维度出现 `0` 即剔除 0 不参与组合；city/salary 限 0-1 个、industry 0-3 个、exp/degree/scale 不限（`combineCalculator.mjs:40-71`）；静态组合按排序键 JSON 去重、`calculateTotalCombinations` 不含空条件时 `-1`（`:121-124,137-177`）。
- **活跃度边界**：`markAsNotActiveSelectedTimeRange` 非法/越界→默认 7，为 `0` 时**强制** `jobNotActiveStrategy=NO_OP`（`index.mjs:192-207`）；空 `activeTimeDesc` 视为「半年前活跃」，命中条件 `0<indexOfActiveText<=阈值`（`:1420-1432`）。
- **工作经验归一化**：`应届生`/`在校生`→合并为单 token `在校/应届`（`index.mjs:172-180`）。〔第十节 K-fix2 更正〕此项**不是** deepwiki 遗漏：deepwiki §3.2 Stage 3 行 3385 已明确「"应届生" and "在校生" are treated as "在校/应届"」。应从「遗漏（两份文档均无）」降级为「已由 deepwiki 记录」。
- **Cookie/登录态副作用**：`getUserInfo.json` code≠0 时发 `LOGIN_STATUS_INVALID`、清空 `boss-cookies.json` 写 `[]`、再抛错（`index.mjs:704-708`）；注入前带 `sameSite` 的 cookie 一律改 `'unspecified'`（`:1717-1722`）；运行期周期性回写 cookie+localStorage（`storeStorage`，登录后/换源后/开聊成功后多处调用，`:1757-1771`）。前文 §5 只讲初始采集。
- **页面守卫**：推荐页 URL 落 `/web/common/403.html`|`error.html` 抛 `ACCESS_IS_DENIED`（→退出码 84 的实际触发点，`index.mjs:688-693`）；每轮开头关闭「设置密保」弹窗 `.dialog-wrap.dialog-account-safe`（`:802-820`）。
- **城市匹配细节**：先在热门城市 `ul.city-list-hot` 按 `textContent===cityName` 找，未果再用 `flattedCityList` 的 `firstChar` 点首字母字母表再找（`index.mjs:551-573,43-52`）。
- **CLI 进程/退出码**（区别于 Electron 侧）：重启间隔由环境变量 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms）覆盖（`main.mjs:22-29`、`daemon-main.mjs:7-14`）；无 cookie 直接 `exit(81)`（`main.mjs:44-47`）；错误→退出码靠 `err.message.includes(...)` 映射（`LOGIN_STATUS_INVALID→82`/`ERR_INTERNET_DISCONNECTED→83`/`ACCESS_IS_DENIED→84`），其余关浏览器 sleep 后重进 `mainLoop`（`main.mjs:70-89`）；daemon 监督：已知退出码原样传播、否则 sleep 后重启（`daemon-main.mjs:32-48`）；`disconnect`→`exit()`（`main.mjs:31-33`）。
- **薪资解析器只支持 `k` 格式**：`parseSalary` 仅识别 `数字-数字k` 与 `数字薪`（`sqlite-plugin/src/utils/parser.ts:40-80`）——「元/天、日结、面议」解析后 low/high 为 null，正是 `index.mjs:952-957` 静默跳过它们的根因。

**Electron UI / 进程管理**
- **三条独立的停止/退出协商路径**（区别于前文已知的「两层重启」）：worker 循环出错后主动问 daemon `check-should-exit`（`utils/worker.ts:3-14`；daemon `daemon.js:131-144`；消费 `READ_NO_REPLY..._MAIN/index.ts:773-777`、`GEEK_..._MAIN/index.ts:158-162`）；`prerequisite-step-by-step-check` 启动自检状态广播（步骤 id `worker-launch`/`basic-cookie-check`/`login-status-check`/`puppeteer-executable-check`，`GEEK_..._MAIN/index.ts:67-93,186-197`；daemon 缓存进 `stepStatusMapByStepId`，`daemon.js:145-161`）；父进程存活轮询自杀（每 1s `process.kill(ppid,0)`，`attachListenerForKillSelfOnParentExited.ts`）——且两 worker 不对称：开聊 worker 用它（`GEEK_..._MAIN/index.ts:201`、`LAUNCH_BOSS_SITE/index.ts:439`），提醒 worker 改用 `process.on('disconnect')→exit(0)`（`READ_NO_REPLY..._MAIN/index.ts:830-832`）。
- **提醒管线的岗位在招检测 `checkJobIsClosed`**：点进 job_detail 解析 `.job-status` 写 `JobHireStatus` 的 `DELETED/CLOSED/HIRING`、6 小时复检缓存、已关闭岗位跳过提醒（`READ_NO_REPLY..._MAIN/index.ts:201-290`）——§4.2 LLM 章节完全未涉及。
- **提醒的时间窗/节流字段**：`rechatLimitDay`（默认 21 天）作候选时间窗过滤（`index.ts:53,507-509`）；`throttleIntervalMinutes`（默认 10）+ `4*Math.random()` 分钟抖动作打扰间隔下限（`index.ts:51-52,625-626`）。前文 LLM 节只覆盖 provider 选择与 `recentMessageQuantityForLlm`。
- **单实例锁只在默认 UI 模式生效**、无 `second-instance` 聚焦，抢锁失败 `app.exit(0)`（`OPEN_SETTING_WINDOW/index.ts:12-15`）；worker/user-entry 模式不抢锁，故 daemon+多 worker+UI 多进程可并存。
- **隐藏强杀快捷键** `Command+Option+Shift+/`：按下即 `app.exit(0)`（`OPEN_SETTING_WINDOW/index.ts:60-69`）。
- **文件日志由 `GEEKGEEKRUN_ENABLE_LOG_TO_FILE=1`（或 dev）门控**，分 `~/.geekgeekrun/log/{log,warn,error}.log` 三档（`main/index.ts:8-11`、`overrideConsole.ts:17-25`）。前文只提根路径。
- **主进程吞掉 EPIPE/ERR_STREAM_DESTROYED**（`uncaughtException` 静默 return，`main/index.ts:15-20`）；worker 未捕获异常统一 `exit(1)`（不在不重启集合内→触发 daemon 重启，`READ_NO_REPLY..._MAIN/index.ts:821-828`）。

**数据库 / 构建 / CI**
- `LlmModelUsageRecord` 上有全库唯一的复合 `@Index(["providerCompleteApiUrl","model","providerApiSecret"])`（`entity/LlmModelUsageRecord.ts:5`）；`JobHireStatus` 枚举 `HIRING/CLOSED/DELETED` 三值均有写入方（`enums.ts:44-48`）——见第「五」节更正 E-fix1（初版此处「CLOSED/DELETED 无写入方」为**误**）。
- **非 Init 迁移统一「先 DROP 5 视图 → 跑 DDL → 重建 5 视图」**模式（`1729182577167`/`1732032381304`/`1746092370665`/`1752380078526`）；`1729182577167` 做列改名 `boss_active_status_record.updateDate→updateTime` + 两列改 nullable；`1732032381304` 改 `boss_info.encryptCompanyId` nullable；`1752380078526` 是唯一带数据回填的迁移（新增 `jobSource` 列后回填 `=JobSource.expect`，对 `mark_as_not_suit_log`/`chat_startup_log` 各 UPDATE 一次）。
- `AutoStartChatRunRecord` 运行记录 ID 来源链：`SqlitePlugin` 经 `--run-record-id` CLI 参数（`sqlite-plugin/src/index.ts:92`，默认 0）作为 `autoStartupChatRecordId` 外键写入 chat/mark 记录（`:233,242`）。
- **真正做 native rebuild 的是 `postinstall: electron-builder install-app-deps`**（`package.json:18`）；`run-build-sqlite-plugin.mjs` 只编译 TS 插件（chdir 到 `sqlite-plugin` 跑 `pnpm run build`）。前文把 `npmRebuild:false` 关联到 `run-build-sqlite-plugin.mjs` 有误。
- 发布脚本 `increase-package-version.mjs` 同时改写 `src/common/build-info.json`（`buildVersion` 自增 / `buildTime` 时间戳 / `buildHash`=`git rev-parse HEAD`，`:25-31`）；`make-dist-for-current-platform.mjs` target 写成 `${target}:${process.arch}`、`js-yaml` 读 `electron-builder.yml`、不支持平台 `exit(1)`；`package.json:20` 有 `build:win` 脚本（前文遗漏项漏列它）。
- CI 补充：Windows 专属 `Patch pnpm` 步骤把 `pnpm.cjs` shebang `#!/usr/bin/env node`→`#!node`（绕 pnpm #5638，`release-ui.yml:28-39`）；依赖装用 `pnpm i --force` 且固定 `pnpm@8.15.9`；release 用 `ncipollo/release-action@v1`（`body: TODO New Release.`，`repo: geekgeekrun`，`:153-161`）。

---

## 五、第四次复核补充（2026-07-18，四代理分区独立核对）

> 说明：本轮按四个子系统分区（CLI 核心 / Electron flow+IPC / pm·daemon·插件·utils / sqlite·UI·构建·CI）各派独立代理逐文件重核。结论：**前四节既有结论在各自范围内基本全部仍成立**（各代理逐条抽验通过），仅发现前文自身 2 处事实/措辞错误（已在原处就地更正，见下 E-fix1/E-fix2）；另新增若干冲突与遗漏。所有新条目均给出 file:line 证据，且已由主审二次抽验（幽灵 handler、block-set 键不一致、daemon socket 级联、更新管线、`JobHireStatus` 写入方均已亲验）。

### 前文自身更正（本轮发现，已就地修改原文）

- **E-fix1**（更正第四节 C 行 171）：原「`JobHireStatus` 枚举 `CLOSED=2`/`DELETED=3` 目前无写入方（仅 `HIRING` 被写入）」**为误**，且与第四节行 163（`checkJobIsClosed` 写 `DELETED/CLOSED/HIRING`）自相矛盾。实际 `CLOSED`/`DELETED` 有 4 处 live 写入：`LAUNCH_BOSS_SITE/index.ts:81,92`、`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:256,267`（均在 live 的 `checkJobIsClosed` 内）。deepwiki 此处（行 6399/7257 归属 `LAUNCH_BOSS_SITE/index.ts:53-108`）反而正确。
- **E-fix2**（更正第四节 B 行 D3）：原「自动更新未启用/功能从未接线」措辞不准。准确说法：仅 `electron-updater` 的自安装未接线；自定义的「检查更新+横幅+手动下载」管线（`features/updater.ts` + IPC `check-update` + `store/index.ts` 轮询 + `MainLayout/index.vue` 横幅）**完整可用**，deepwiki（行 2687-2707/1329/7583-7586）对此描述正确。

### A. 新增矛盾（deepwiki 错，前四节亦漏）

| # | 问题 | 文档 | 代码实际 |
|---|------|------|----------|
| E1 🟠 中高 | **IPC handler 注册表既列幽灵、又大面积漏真**（§2.2「Complete IPC Handler Registry」）。比第一节行 44「行号整体偏移」更严重 | 行 1301-1332 | 幽灵 handler（源码零命中）：`prepare-run-geek-auto-start-chat-with-boss`（行 1307）、`check-dependencies`（行 1310）——已亲验 `ipc/**` 源码无此二者。误归属：`setup-dependencies` 实注册于 `window/browserDownloadProgressWindow.ts:59`（非 `ipc/index.ts`）。**漏列**的真实 handler（均在 `OPEN_SETTING_WINDOW/ipc/index.ts`）：`stop-read-no-reply-auto-reminder:245`、`get-task-manager-list:272`、`stop-task:285`、`test-llm-config-effect:509`、`close-llm-config:437`、`no-reply-reminder-prompt-edit:469`、`close-resume-editor:479`、`login-with-cookie-assistant:546`、`config-with-browser-assistant:555`、`pre-enter-setting-ui:565`、`common-job-condition-config:600`、`check-update:542`、`close-read-no-reply-reminder-llm-mock-window:538` 等约 12 个 |
| E2 🟡 低 | **ER 图第 3 条伪造外键**（扩充第一节行 40 已列的两条）| 行 1602 / 6247，标注 `BossInfo ||--o{ ChatMessageRecord`（`encryptFromUserId/encryptToUserId`）| `entity/ChatMessageRecord.ts:9-13` 仅有两个字符串列，无 `@ManyToOne`、无指向 `BossInfo` 的外键 |
| E3 🟡 低 | **deepwiki 内部对 laodeng `toString` 先错后对**（扩充第一节行 52）| 行 2399「returns `[native code]`」（错）vs 行 5878「WeakMap 关联原函数源码」（对）| `laodeng/index.js:30-39,74` 返回 WeakMap 登记的原函数真实源码；行 5878 正确、行 2399 与之矛盾 |
| E4 🟡 低 | **§3.2 流水线 mermaid 另一处误标节点**（并入第一节行 36 对该图的整体否定）| 行 3286「CompanyMatch --> No --> MarkNotSuit」| 白名单未命中的岗位在 `getTempTargetJobIndexToCheckDetail`（`index.mjs:1018-1024`）根本不会被选中，`index.mjs:1476-1489` 对其执行 `continue`（静默跳过），**不**触发 not-suit；真正触发 companyName 标记的是黑名单 `blockCompanyNameRegExp`（`index.mjs:1410-1413`）|

### B. 新增遗漏（代码有实质逻辑，deepwiki + 前四节均无）

**CLI 自动开聊核心**
- **E5 🟠 中** `expect` 源运行期扇出为「每个期望岗位标签一个源」：第四节行 151 只覆盖 jobSource 的**配置级归一化**（产出单个 `{type:'expect'}`）；`index.mjs:738-767`（`toRecommendPage`）对 `expect` 源 `waitForSelector` 后遍历页面上所有期望岗位标签，用 `:nth-child(n)` 为**每个标签**各生成一个含独立 `getIsCurrentActiveSource/setToActiveSource` 的 computedSource——单个归一化源在运行期被展开成 N 个可轮换源。〔第十节 K-fix3 更正〕E5 原文「deepwiki + 前四节均无」中的「deepwiki 均无」**不成立**：deepwiki §3.1「Expect Source」行 2966-2978 已描述该运行期扇出（「Multiple expect jobs = multiple sources / creates a separate source for each」，含 `:nth-child(${index + 1})` 语法）。E5 的准确定位应为「**前四节**（本审计）未展开此运行期扇出」，而非 deepwiki 遗漏。

**Electron 提醒 worker**
- **E6 🟠 中** 提醒 worker（`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`）的 `mainLoop` 有一整套**自有的登录态/风控页面守卫**（§4.2 只画候选筛选与内容源，第四节 C 只记 `checkJobIsClosed` 与时间窗）：`:370-405` 落 `web/user/*` 清空 `boss-cookies.json` 拉起登录助手并抛 `THROW_FOR_RETRY`；`:406-423` 落 `403.html`/`error.html` 抛 `ACCESS_IS_DENIED`；`:424-458` 落 `verify-slider` 验证码页 `waitForResponse(zpAntispam/v2/geetest/validate)` 通过后抛 `CAPTCHA_PASSED_AND_NEED_RESTART`；`:472-486` 每轮关「设置密保」弹窗 `.dialog-wrap.dialog-account-safe`；候选谓词还有 `:515` 「开场问题，期待你的回答」独立分支。

**pm / daemon / 启动 / 插件**
- **E7 🟠 中** daemon 的 GUI socket 一断开即**级联杀掉经该连接启动的全部 worker**：`daemon.js:97-101`（`socket.on('close')` 对 `socketToWorkerIdSetMap.get(socket)` 内每个 workerId 调 `stopWorker`）＋ `:208-218`（`start-worker` 时注册进该集合）。deepwiki 行 1954 只说「清理 userProcessClients」半截。
- **E8 🟠 中** 登录页启动器（`launch-bosszhipin-login-page-with-preload-extension/index.mjs`）：`:37-51` `targetcreated` 时自动 `page.close()` 关闭第 1 个之外的所有新标签页；`:101-107` 落 `security-check.html` 再 `waitForNavigation`；`:55-59` 登录页 `close` 事件即 `browser.close()`+`electron.app.quit()`。§5 认证流程均未覆盖。
- **E9 🟡 低** `DingtalkPlugin`（`dingtalk-plugin/index.mjs`）：`:39-44` `SIGINT` 时先 `sendMergedMessage()` 再 5000ms 后 `exit(0)`（带 FIXME）；`:54-55` 每次 `apply` 先 destroy 再重设计时器，故 SIGINT 监听器每次 apply 重注册。§6 只列 2 分钟合并计时器。
- **E10 🟡 低** `utils/windows-only/file.mjs:3-25` 的 `getExecutableFileVersion`（`wmic ... get Version`）为**死代码**——全仓（除 node_modules）无引用者；是 CLAUDE.md 点名的 `windows-only/` 唯一文件。

> **附带真实 bug（非文档问题，供修复参考）**：block-set 键身份不一致。**检查侧**用列表项 `encryptBossId`（`index.mjs:1013-1014`），**运行期写入侧**却用详情 `encryptUserId`（`:1199` 写 `blockBossNotActive`、`:1492`/`:1564` 写 `blockBossNotNewChat`），而 DB 启动播种刻意转成 `encryptBossId`（`sqlite-plugin/src/index.ts:206,210`）与检查侧一致——若 `encryptUserId !== encryptBossId`，本轮刚拉黑的 boss 在后续列表判定中不会被识别，去重失效。另 `:1484` 把 `blockBossNotActive`（存 user/boss id）并入对岗位 id `encryptId` 的 `.includes` 判定，键域进一步混淆。性质同前文 `overrideConsole.ts:60` 的附带 bug。

### 收敛判断

第 5 轮相对前四轮的新增均为**深层/边角逻辑**（幽灵 handler 清单、提醒 worker 独立守卫、daemon socket 级联、expect 扇出等），前四节覆盖的主干结论无一被推翻；本轮唯二的实质更正是前文自身的 E-fix1/E-fix2。核心冲突面已趋稳定，剩余属长尾遗漏。

---

## 六、第五次收敛复核补充（2026-07-18，最少着墨章节 + 未覆盖模块扫描）

> 说明：本轮两代理分别针对「前五轮着墨最少的 deepwiki 章节」（§1/§6/§9/§10/§11）与「完全未覆盖的源码模块」做收敛核对。**两代理均独立判定「趋于收敛」**：前五节主干结论无一被推翻或需再更正，本轮新增全部集中在 mermaid/依赖图长尾冲突、`LAUNCH_BOSS_SITE` 手动浏览录制管线、以及若干边角模块。逐条已在真实代码 file:line 证实（下列 F1/F3/L1 及 CLI 崩溃 bug 已由主审亲验）。

### A. 新增矛盾（长尾，deepwiki 错）

| # | 类型 | 严重度 | deepwiki 位置 | 代码 file:line | 说明 |
|---|------|--------|--------------|----------------|------|
| F2 | 冲突（行号张冠李戴）| 🟡 低 | §2.6 行 2330「Taps `newChatStartup` … `index.ts:200-207`」| `sqlite-plugin/src/index.ts:230-237` 才是 `newChatStartup` tap；`:200-207` 实为另一 hook 体内的 `chattedBossIds` 循环 | 非单纯行号漂移，指向了别的 hook 逻辑 |
| F3 | 冲突（伪造 hook 名）| 🟡 低 | §10.2 插件类图 note 行 9042「`hooks.saveJob.tapPromise('SqlitePlugin', …)`」| 全仓 grep `saveJob` **零命中**（已亲验）| SqlitePlugin 从不 tap `saveJob` |
| F4 | 冲突（伪造依赖边 + 内部矛盾）| 🟡 低-中 | §10.2 Workspace Dependency Graph 行 8994「`Sqlite --> Utils`」| `sqlite-plugin/package.json:6-12` 依赖中**无 `@geekgeekrun/utils`** | 伪造边；且与同章行 8850-8866 那张不含此边的图自相矛盾 |

### B. 新增遗漏（代码有实质逻辑，deepwiki + 前五节均无）

- **F1 🟠 中** SqlitePlugin 还 tap 了 `jobDetailIsGetFromRecommendList`（**两次**，`sqlite-plugin/src/index.ts:216,221`——分别落库岗位信息与 `JobHireStatus.HIRING`）与 `jobMarkedAsNotSuit`（`:239`）。其中 `jobDetailIsGetFromRecommendList` 在前五轮审计中零出现，是全新遗漏；§2.6 SqlitePlugin「Key Responsibilities」（行 2327-2330，仅列 pageGotten/userInfoResponse/mainFlowWillLaunch/newChatStartup 四 tap）与生命周期 hook 表（行 2304-2316）均漏。〔第七节 G-fix 更正〕原文「**在 deepwiki 中零出现**」措辞有误：该 hook 名实出现在 deepwiki 数据流图行 7233（`JobDetailHook` 节点，另 4763-4778 亦提及），只是被 §2.6 的 SqlitePlugin taps 清单遗漏——结论（§2.6 漏描此 tap）成立，「全文零出现」不成立。
- **M1 🟠 中** `LAUNCH_BOSS_SITE/index.ts:117-159` `getCurrentJobSource`：手动浏览时探测当前岗位来源（recommend 看 `.active`、expect 看期望标签 `.active`、search 读 `.page-jobs-main.__vue__.formData.query`），用于给手动录入的 chat/mark 记录打 `JobSource` 标签（`:215,225,231,267,271,281`）。两文档 grep 零命中。
- **M2 🟠 中** `LAUNCH_BOSS_SITE/index.ts:399-432` `NEW_WINDOW` 命令协议 + 浏览器生命周期：经 fd:3 JSONStream 收 `{type:'NEW_WINDOW',url}`→`newPage()+goto`；启动回写 `SUB_PROCESS_OF_OPEN_BOSS_SITE_READY`；`targetdestroyed` 且无剩余页时 `browser.process().kill()`+回写 `..._CAN_BE_KILLED`+`exit(0)`。这是**独立于 daemon/worker 的另一条 fd:3 父子通道**，两文档零命中。
- **M3 🟠 中** `LAUNCH_BOSS_SITE/index.ts:192-283` 手动录制的防陈旧页守卫 + 理由升级：`negativefeedback/save.json` 拦截以 `securityId`（`:201-206`）比对当前详情，翻页不一致即丢弃；从 POST body `code` 回填 UI 实选理由，命中「活跃度低」时把 `markReason` 从 `USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON` **升级为 `BOSS_INACTIVE`**（`:233-236`）；`friend/add.json`（`:260`）、`historyMsg`（`:320`）各有 jobId/bossId 守卫。deepwiki 仅泛述被动录制，无守卫/升级逻辑。
- **L1 🟡 低** `store/index.ts:19` 更新轮询 `setInterval(checkUpdate, 30 * 30 * 1000)`=900000ms（15 分钟），字面**疑似把 `30*60*1000`（30 分钟）误写**（已亲验，对比同文件 taskManager 的 2s）。附带潜在笔误 bug。
- **L2 🟡 低** `main/window/cookieAssistantWindow.ts:58-82` 无浏览器回退链：登录助手启动前若无可用浏览器，自动弹 `configWithBrowserAssistant({autoFind:true})` 重探，仍无则报错中止。
- **L3 🟡 低** `USER_CANCELLED*` 取消码族（`login-with-cookie-assistant.ts:19` `USER_CANCELLED_LOGIN`、`config-with-browser-assistant.ts:22`/`open-browser-download-window.ts:24` `USER_CANCELLED_CONFIG_BROWSER`、`first-launch-notice-window.ts:38`/`common-job-condition.ts:24` `USER_CANCELLED`）——助手窗「关闭即 reject」的取消码是各流程控制流分支（如 `cookie-invalid-handle-plugin.ts:47,115` 据此抛 `LOGIN_STATUS_INVALID`）。两文档零命中。
- **L4 🟡 低** `first-launch-notice-window.ts:12-23` 首启协议门：以 `~/.geekgeekrun/storage/ui-first-launch-notice-flag`（写入 `buildInfo.version`）作首启同意标记并门控，版本化写入逻辑无描述。

> **附带真实 bug（非文档问题，高价值，供修复参考）**：**CLI `pnpm start` 会在插件注册阶段崩溃**。`SqlitePlugin.apply()` 在 `sqlite-plugin/src/index.ts:216` tap `hooks.jobDetailIsGetFromRecommendList`（及 `:239` `hooks.jobMarkedAsNotSuit`），但 CLI 的 `run-core-of-geek-auto-start-chat-with-boss/main.mjs:48-64` hooks 对象**未定义这两个 hook**，而 `initPlugins(hooks)` 在 `:65` 于 `mainLoop` 之前调用——`undefined.tapPromise` 立即抛 TypeError。此二 hook 仅在 UI worker `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:111,114` 定义。这从代码侧坐实了 deepwiki 把 `main.mjs` 当作权威 hook 初始化点的描述失真（承接第一节🟠「GtagPlugin/`jobMarkedAsNotSuit` 属 UI 变体」，本轮进一步发现 SqlitePlugin 亦依赖二者致 CLI 断裂）。

### 收敛判断

**本审计已趋于收敛。** 第 6 轮两代理独立核对最少着墨章节与未覆盖模块后，未推翻任何前五节主干结论；新增均为 mermaid/依赖图长尾、`LAUNCH_BOSS_SITE` 手动浏览管线侧面、与边角模块。§1 技术栈版本、§9 路由/UI 版本、§10 构建叙述、§11 术语表经逐条打开代码核对**大面积准确**。冲突面已稳定，剩余为长尾遗漏（可按需增补，不影响「以代码为准重梳高风险章节」的既有结论）。

---

## 七、第六次收敛复核补充（2026-07-18，四代理分区独立核对：leaf 包 / UI 渲染层 / sqlite·构建·CI / §1·§11·图表）

> 说明：本轮按四分区各派独立代理逐文件重核（scope 分别为：utils·dingtalk·laodeng·登录页·pm｜UI 渲染层 §9｜sqlite·构建·CI·patches §8/§10｜§1 版本·§11 术语·全文 mermaid/依赖图）。结论：**前六节主干结论无一被推翻**，四代理各自范围内均独立判「已收敛」。§1 版本号、§11 术语表、§8 物理 ER、§10 依赖表经逐条打开代码核对**大面积准确**。本轮唯一自身更正为 F1 一处措辞（已就地改，见上 G-fix）；新增 2 条中等冲突、其余全为低severity 长尾。下列已由主审亲验：headful 误标、`save-llm-config` 文件夹冲突、native-module 误述、gtag 表缺 4 tap、`geek_geek_run.db`、过 EOF 行锚、`setDomainLocalStorage` 拦截桩、GtagPlugin 7 tap。

### A. 新增矛盾（deepwiki 错，前六节亦漏）

| # | 问题 | 文档 | 代码实际 |
|---|------|------|----------|
| G1 🟠 中 | **`run-build-sqlite-plugin.mjs` 被误述为「编译 better-sqlite3 原生模块」**，且 deepwiki 内部自相矛盾 | 行 8378「Pre-build step: `run-build-sqlite-plugin.mjs` compiles the `better-sqlite3` native module」/ 图节点 8394「Native Module Build…better-sqlite3」/ 行 8651 | 该脚本仅 chdir 进 `packages/sqlite-plugin` 跑 `pnpm run build`＝`rimraf dist && tsc --outDir dist`（`sqlite-plugin/package.json:21`，纯 TS→JS），从不碰 `.node` 二进制。真正的 native rebuild 是 `postinstall: electron-builder install-app-deps`（`ui/package.json:18`），**deepwiki 自己在行 8637 又写对了**→内部矛盾。（承接第四节行 174 已就 audit 自身修正此事实，但从未记 deepwiki 亦犯同错的行号）|
| G2 🟠 中 | **LlmConfig 保存路径：§9.2 图误标 `write-storage-file`→storage，实为 `save-llm-config`→config 文件夹**，且与 §2.2 自相矛盾 | 行 7746-7756（§9.2 mermaid）`handleSubmit() --> write-storage-file IPC --> llm.json`；§9.2 窗管图 7655-7675 把 `llm.json` 归入「Configuration **Storage**」子图 | `LlmConfig/index.vue:353` invoke `save-llm-config`（非 `write-storage-file`）、`:358-359` 经 `fetch-config-file-content` 读 `config['llm.json']`；handler `ipc/index.ts:430` 用 `writeConfigFile('llm.json')` 写 **config** 文件夹。**deepwiki §2.2 行 1469-1488 反而写对了**（列出 `save-llm-config` handler 及其 body）→ 图与叙述内部矛盾。区别于第一节行 39 的简历路径条目（那是 ResumeEditor/`save-resume-content`）|
| G3 🟡 低 | **第三个伪造运行库文件名 `geek_geek_run.db`**（扩充 C5）| 行 5040（LLM 数据流图）`DB[("geek_geek_run.db")]` | 运行库实为 `~/.geekgeekrun/storage/public.db`（`runtime-file-utils.mjs:253-254`）。C5 只记了 `database.sqlite`（行 786/863/8119），`geek_geek_run.db`（行 5040）是**第三个**独立伪造名，前文未录 |
| G4 🟡 低-中 | **浏览器实为有头（headful），deepwiki 主动标注「headless」**（区别于 O1 的「未文档化」——此为**主动误标**）| 行 597 图节点「puppeteer@24.19.0<br/>**Headless Chrome**」、行 857 §1.2 硬件表「Electron processes + **headless** Chromium」| `index.mjs:1703` 明确 `headless: false`。O1 把启动参数记为**遗漏**，此处 deepwiki 正面把它说成 headless 是**事实性冲突** |
| G5 🟡 低 | **多处 `package.json` 源码行锚超出文件末尾（EOF）**（区别于第一节行 57 的 .mjs/.ts 行号漂移，此为指向文件末尾之后的伪锚）| 行 243 TypeORM 引 `sqlite-plugin/package.json:137-139`（该文件仅 24 行，`typeorm` 实在 `:11`）；行 155 引 `pm/package.json:1-107`、行 168 引 `pm/package.json:95-107`（该文件仅 25 行）| 三处行锚均越过 EOF，为凭空生成 |
| G6 🟡 低 | **§9.3 误述 `isStopping` 由按钮设置** | 行 7982「The '停止开聊' button invokes a stop command **and sets a local `isStopping` state**」| `RunningStatus.vue:26-29` 按钮 handler 只 invoke `stop-geek-auto-start-chat-with-boss`；`isStopping=true` 仅由 IPC 事件 `geek-auto-start-chat-with-boss-stopping` handler（`:32-36`）设置。因果误述 |

### B. 新增遗漏（代码有实质逻辑，deepwiki + 前六节均无）

- **G7 🟠 中** **GtagPlugin 事件表只列 7 个 tap 中的 3 个**：§2.6 表（行 2349-2353）仅 `newChatStartup`/`jobMarkedAsNotSuit`/`sageTimeEnter`（均准确），漏 `GtagPlugin.ts`（实路径 `packages/ui/src/main/utils/gtag/GtagPlugin.ts:25-37`）的另 4 tap：`noPositionFoundForCurrentJob`→`no_position_found_for_current_job`、`noPositionFoundAfterTraverseAllJob`→`no_position_found_after_traverse_all_job`、`encounterEmptyRecommendJobList`→`encounter_empty_rec_job_list`、`sageTimeExit`→`sage_time_exit`（仅末者在 §10.4 时序图另有出现）。
- **G8 🟡 低** `setDomainLocalStorage` 的**请求拦截桩**：`utils/puppeteer/local-storage.mjs:3-10` 先 `setRequestInterception(true)` 再对**每个请求** `r.respond({status:200,body:':)'})`，故真实页面从不加载/渲染——它靠这个假 200 在 origin 上仅 `localStorage.setItem`。deepwiki 行 5907 只说「navigates…executes localStorage.setItem」，漏掉这整个拦截桩（正是该函数的要点）。
- **G9 🟡 低** `RunningStatus.vue:53-59` 的**核心组件损坏自愈路径**：挂载时若 `run-geek-auto-start-chat-with-boss` 以含 `NEED_TO_CHECK_RUNTIME_DEPENDENCIES` 的 message reject，显示「核心组件损坏，正在尝试修复」并 `router.replace('/')`（强制 BootstrapSplash 重检）。deepwiki §9.3（行 7978-7985）零提及；全文 grep `NEED_TO_CHECK_RUNTIME_DEPENDENCIES` 零命中。
- **G10 🟡 低** `pm/package.json` 声明的入口/脚本指向**不存在的文件**：`:5` `"main":"main.js"`、`:7-10` `start:worker`/`dev:worker`→`electron ./worker`，但包内只有 `daemon.js`（无 `main.js`/`worker.js`，worker 源实在 `run-core-*` 与 UI `*_MAIN` flow）。deepwiki（行 896/8338/8924）把 pm 描述为「daemon/worker TCP 通信」，暗示 worker 模块驻留 pm——伪入口文件与「worker 在别处」的实情两文档均无。
- **G11 🟡 低** `pm/daemon.js` 作为 **Electron 进程**运行并带 GUI 抑制前导：`:1-25` `require('electron')`、`app.dock.hide()`、no-op `app.on('ready')`、`app.on('window-all-closed', e=>e.preventDefault())` 以无窗常驻。deepwiki 零命中；解释了 `electron ./daemon` 何以无可见窗。
- **G12 🟡 低** `waitForPage` 助手全无描述：`utils/puppeteer/wait.mjs:1-32` 轮询 `browser.pages()`（默认 `polling=1000`/`timeout=10000`）按新→旧扫描谓词；被提醒 worker `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:226` 消费。deepwiki grep `waitForPage` 零命中。
- **G13 🟡 低** laodeng `handle()` **对当前文档也立即注入**：`laodeng/index.js:123-132` 同时 `await p.evaluate(stealthScript)`（已加载文档）与 `p.evaluateOnNewDocument(stealthScript)`。deepwiki 行 2398/5881 只提 `evaluateOnNewDocument`，低估了对已开页的即时 `evaluate`（区别于已记的 toString/console 项）。
- **G14 🟡 低** DingtalkPlugin 队列/定时器状态为**模块级单例**（非每实例）：`dingtalk-plugin/index.mjs:4-5` `sendQueueTimer`/`collectedMessageList` 为跨全部实例共享的模块级变量，`apply()`（`:54-55`）每次 destroy+重建定时器。E9 记了 SIGINT/重注册角度，未记此共享模块态特性。
- **G15 🟡 低** §11 缩写表（行 9565）把 LLM 释义为「generating reminder messages (**Gemini/GPT**)」，但 Gemini 非已配置 provider（仅遗留、worker 不读的 `autoReminder.geminiApiKey`，见第一节遗漏项）；实配预设为 DeepSeek/GPT-4o-mini/Qwen 等。

### C. 补强（根因同 H1，但出现在前文未点名的 §1/§2 图中）

- §1「Process Architecture Diagram」（行 118）把 TCP daemon 标为 `daemon-main.mjs`；§2「System Overview」画 `PM --spawn--> RunCore --> GeekAutoStart`——二者均把遗留 CLI daemon/run-core（fd:3+IPC）与 UI worker 路径（真正的 TCP/socket daemon 是 `packages/pm/daemon.js`）混为一谈，与 H1 同源，仅因这两张具体图前文未引而补记。

### 收敛判断

**本审计确认已收敛。** 第 7 轮四代理分区独立核对后，前六节主干结论无一被推翻；唯一自身更正为 F1 一处措辞（G-fix，已就地改）。新增 15 条中，仅 G1/G2 为中等冲突（且二者 deepwiki 均**自相矛盾**——正确说法在文档他处已存在），其余 13 条为低severity 长尾（过 EOF 伪行锚、headful 误标、小助手/宿主进程细节的遗漏、图表局部）。§1 版本、§11 术语、§8 物理 ER、§10 依赖表大面积准确。**冲突面已稳定，可停止迭代**；剩余长尾可按需增补，不影响「以代码为准重梳 §2.2 IPC / §3.2 过滤 / §4.2 LLM 高风险章节」的既有结论。

---

## 八、第七次长尾深挖复核补充（2026-07-18，四代理：行锚完整性 / 未覆盖源文件 / 高风险三章逐行 / 数据层字段级）

> 说明：应「继续追长尾」要求，本轮四代理分别做：(1) 全文 `file:line` 行锚完整性扫描（越 EOF / 张冠李戴类）；(2) 未被两文档提及的源文件普查（遗漏类）；(3) §2.2 IPC / §3.2 过滤 / §4.2 LLM 三高风险章逐行重读；(4) sqlite handlers/entity/view/enum 字段级核对。结论：**前七节主干与结论无一被推翻**；§3.2、数据层字段、enum 全量经逐条核对**高度准确**。本轮 2 条中等（I1 LLM 上下文语义、I5 worker_threads DB 读取层），其余长尾；并把 G5 的行锚问题**确证为系统性**。下列均已主审亲验（LLM `isSelf`+DOM 来源、fd:4 伪造、5 个短包 package.json 越 EOF、worker_threads DB 层、字段缺列）。

### A. 新增矛盾（deepwiki 错，前七节亦漏）

| # | 问题 | 文档 | 代码实际 |
|---|------|------|----------|
| I1 🟠 中 | **LLM 上下文实为「求职者自己发过的消息」，非双向聊天记录，且取自实时 DOM 而非 `ChatMessageRecord` 库** | 行 4938/4944/4949-4951/4964-4966 称上下文为「Chat History (Last N Messages)」「conversation continuity」，来源标为 `ChatMessageRecord` SQLite 实体，且「Messages include both text and images」| `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:629-631` `messageList = historyMessageList.filter(it=>it.bizType!==101 && **it.isSelf**).slice(-recentMessageQuantityForLlm)`——**仅求职者自己发出的消息**，boss 回复被排除；来源是实时页面 DOM `.message-content .chat-record` 的 `.__vue__.list$`（`index.ts:604-609`），非 DB 实体。这些消息被作为 `assistant` 轮＋固定反重复 `user` 提示推入（`boss-operation.ts:162-175`），实为「勿与这些雷同」的负例，而非会话上下文。区别于 O3（8-20 clamp）与第四节行 164（时间窗/节流）|
| I2 🟡 低 | **§2.2「Stdio Configuration」伪造 fd:4 IPC channel** | 行 1404-1411 称子进程以 `stdio:['inherit','inherit','inherit','pipe','ipc']` 拉起、「**fd:4: IPC channel for process coordination**」，引 `ipc/index.ts:264-265` | 该文件唯一 spawn（`open-site-with-boss-cookie`）为 `stdio:['inherit','inherit','inherit','pipe']`（**4 元素、无 `'ipc'`/fd:4**，`ipc/index.ts:369`）。fd:3 pipe+JSONStream 半截属实（同 M2），fd:4 IPC 为凭空虚构。区别于 H1（pm-daemon worker 用 `['ignore','pipe','pipe']`）与 E1（handler 表）|
| I3 🟡 低 | **短子包 `package.json` 的 `Sources` 行锚系统性越过 EOF**（把 G5 从个例升为系统性规律）| 行 189 `pm/package.json:97-102` / 行 195 `:95-107`（文件 25 行）；行 211 `geek-auto-start-chat-with-boss/package.json:59-64`（15 行）；行 222 `run-core-.../package.json:108-122`（20 行）；行 284 `launch-bosszhipin-.../package.json:80-94`（17 行）；行 2994 `constant.mjs:35-38`（6 行）| 五个短子包 manifest ＋ 6 行的 `constant.mjs` 被引的**每一个** `:NN-MM` 多行范围都超出真实行数。抽验 40 文件：`.mjs/.ts/.vue` 源锚均落在 EOF 内（属第一节行 58 的「漂移」另一类），唯**短 `package.json`/常量文件的 `Sources` 页脚**被 DeepWiki 凭空编造合理外观的多行范围——低severity 但完全系统性 |
| I4 🟡 低 | **§2.3 变更检测表把 `getJobInfoIfIsEqual` 少列为 6 字段**，且与 §8.3 自相矛盾 | 行 1701 称其只比较 `jobName/positionName/salaryDesc/address/postDescription/showSkills`（6 个）| `handlers.ts:73-99` 实比较 13 字段（`encryptUserId/invalidStatus/jobName/positionName/locationName/experienceName/degreeName/salaryDesc/payTypeDesc/address/jobStatusDesc` ＋ `postDescription` 清洗 ＋ `showSkills` 排序）；**§8.3 副本行 7057 反而完整正确**→内部不一致 |

### B. 新增遗漏（代码有实质逻辑，deepwiki + 前七节均无）

- **I5 🟠 中** **一整套 `node:worker_threads` 线程内 DB 读取层**（`OPEN_SETTING_WINDOW/utils/db/index.ts` ＋ `.../db/worker/index.ts`），是与两文档聚焦的 pm daemon/worker **进程**模型并存的**第二套线程并发模型**：`db/index.ts` 经 electron-vite `?nodeWorker&url` 惰性起线程，做 `DB_INIT_SUCCESS/DB_INIT_FAIL` 握手、`workerExitCode` 跟踪＋退出后重建（`:8-33`），并以 **UUID 关联的请求/响应 RPC** 走 `parentPort`（`createWorkerPromise`，`:35-51`）；`db/worker/index.ts` 经 `initDb(getPublicDbFilePath())` 开 `public.db`，服务 5 视图实体的分页 `findAndCount`（默认 pageSize 10、chat/mark 按 `date DESC`）、`getJobHistoryByEncryptId`、以及 `saveAndGetCurrentRunRecord`（建 `AutoStartChatRunRecord`——**UI 侧 run-record ID 来源**，与第四节行 174 的 CLI `--run-record-id` 互补，`:166-172`）。deepwiki 仅在 §3.4 一处「Relevant source files」引用块列了这两文件，并把其降为 IPC handler 表里的一行「Query via X()」，线程架构/RPC/握手全无描述。
- **I6 🟡 低** 渲染层表单逻辑模块 `renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts`：**薪资计薪方式 月↔年 换算**（切换时 `×10/12`，`:240-274`）、`ensureSalaryRangeCorrect`（解析/clamp/low>high 交换，`:50-69`）、三条正则的**实时校验器（发 gtag 事件）**、预设模板列表（`expectCompanyTemplateList` 大厂/阿里/字节/百度/腾讯/外包、`blockCompanyNameRegExpTemplateList`，`:150-198`）、`normalizeCommaSplittedStr`（`:276-282`）。deepwiki 只提配置字段 `expectSalaryCalculateWay`，不提此文件及其换算/预设/校验逻辑。
- **I7 🟡 低** `dingtalk-plugin/service.mjs` 的**真正钉钉机器人 HTTP 传输层**：`requestDingtalkNotify` 以 `access_token` query 参 POST `https://oapi.dingtalk.com/robot/send`（`:13-30`）、`createTextMessage` 组 `{msgtype:'text',...}` body（`:1-11`）。§6 与 E9/G14 只覆盖 `index.mjs` 的定时/队列，发送端点与 payload 形状无描述。
- **I8 🟡 低** `OPEN_SETTING_WINDOW/app-menu.ts` ＋ `main/commands/index.ts`：import 期构建的 Electron 应用菜单（mac/非 mac 变体）与**隐藏的按窗口 devtools 快捷键 `CommandOrControl+Shift+I`**（「为当前窗口打开调试工具」→`openDevTools(win)`，`app-menu.ts:50-64`、`commands/index.ts:3-5`）。两文档零命中。
- **I9 🟡 低** LLM「open」模板**在 rechat 场景也被无条件作为首个 user 轮注入**：`requestNewMessageContent` 恒 `getValidTemplate({type:'open'})` 并在历史之前 push 一条 `role:'user'`（`boss-operation.ts:156-160`），与 rechat/open 场景无关。deepwiki §4.2「Context Building」（行 4930-4968）只描述简历 system 提示＋聊天历史，漏此第二模板（区别于已记的 `openContentSource`/`constantOpenContent` open 分支遗漏）。
- **I10 🟡 低** §8.2 ER 图/schema 表**漏若干真实实体列**（区别于第一节行 40 已记的命名错）：`LlmModelUsageRecord.promptCacheHitTokens`/`promptCacheMissTokens`（DeepSeek 缓存 token，`LlmModelUsageRecord.ts:34,39`）在 §8.2 ER 与 schema 表均无；`MarkAsNotSuitLog` §8.2 schema 表漏 `encryptCurrentUserId`(`:15`)/`markFrom`(`:23`)/`autoStartupChatRecordId`(`:43`)，其中 `autoStartupChatRecordId` §8.2 ER 亦无；`JobInfo.publishDate`(`:36`) 两处 ER 块均无（schema 表 6569 有）。均为图/表简化遗漏，非代码侧事实错。

### 收敛判断

**长尾深挖后仍收敛。** 第 8 轮把 §3.2、数据层字段、enum 全量确认为高度准确，且未推翻任何前七节结论。本轮 2 条中等——I1（LLM 上下文语义：自发消息负例 + 实时 DOM 来源，而非双向历史 + DB 实体）与 I5（worker_threads DB 读取层）——均为**已记「§4.2 以 mock 为中心、非 worker」「进程模型」主题下的更深一层细节**，非新方向。I3 把行锚问题从个例升为「短包 manifest 页脚系统性伪造」的规律性结论。**至此第 7/8 两轮的新增已明显收敛为长尾细化与图表简化**，建议将 I1/I5 纳入未来 §4.2/§2.4/§8 的以代码为准重写清单，其余为可选低优先填充。

---

## 九、第八次长尾深挖复核补充（2026-07-18，preload/构建配置自审 + 全 117 张 mermaid 图 / 配置模板值 / 退出码·README）

> 说明：本轮主审直接核 preload + 构建工具链配置（前八轮从未审），另三代理分别做：(1) 全文 **117 张 mermaid 图**逐一语义核对（节点/边/标签 vs 代码）；(2) 配置模板与提示词模板的**字面默认值**核对；(3) **退出码全枚举** + README 引用准确性。结论：**配置/提示词模板值全部准确**（该面已收敛，无新增）；退出码空间完整枚举（无 87+）；**117 图中约 105 张准确**，新增集中在少数被凭空捏造的边/标签，以及两张退出码表的漏列。前八节主干无一被推翻。下列已主审亲验：`pm-->autochat` 伪边、`save-config-file-from-ui` 输出集、调用顺序倒置、§10 退出码表漏 83/85、README:157-159 错配、渲染层 vite 插件误列。

### A. 新增矛盾（deepwiki 错，前八节亦漏）

| # | 严重度 | 问题 | 文档 | 代码实际 |
|---|--------|------|------|----------|
| J1 | 🟠 中 | **§10.1 依赖图伪造边 `pm --> autochat`** | 行 8616 | `pm/package.json:21-24` 依赖仅 `JSONStream`+`split2`，从不 import 自动开聊包；pm 是通用 daemon/worker 管理器。图标注 sourced to package.json，伪边尤其突出（承接 §四/§六 dep 图 F4/`PM-->UI` 系列，为**又一条**伪依赖边）|
| J2 | 🟠 中 | **保存配置数据流图的输出集错误**：`save-config-file-from-ui` 的产物画错 | 行 4347（节点 `boss.json`/`dingtalk.json`/**`common-job-condition-config.json`**）| 该 handler 实写 `dingtalk.json`(`ipc/index.ts:73`)、`boss.json`(`:179`)、`target-company-list.json`(`:183`)——**不写** `common-job-condition-config.json`（后者经独立窗口路径 `commonJobConditionConfigWindow.ts:48`）。图凭空加了 CommonConfig、又漏了 target-company-list |
| J3 | 🟠 中 | **auto-chat 调用图顺序倒置** | 行 2740 边链 `toRecommendPage --> initPuppeteer --> launchBrowser` | `index.mjs:1697-1734`：`mainLoop` 先 `initPuppeteer()`→`puppeteer.launch()`，**之后**才 `toRecommendPage(hooks)`。真实序为 mainLoop→initPuppeteer→launch→toRecommendPage |
| J4 | 🟠 中 | **`main.mjs` 启动子图伪造 `ApplyPlugins --> GtagPlugin` 边** | 行 2254（subgraph "Application Startup [main.mjs]"）| CLI `main.mjs:38-41` initPlugins 只 apply `DingtalkPlugin`+`SqlitePlugin`；`GtagPlugin` 仅 UI worker（`GEEK_..._MAIN/index.ts:44`）。承接第一节🟠「GtagPlugin 属 UI 变体」，此为该错的**图形化实例** |
| J5 | 🟠 中 | **§10 退出码表漏列 83 与 85** | 行 9399-9403 仅列 `81 COOKIE_INVALID`/`82 LOGIN_STATUS_INVALID`/`84 ACCESS_IS_DENIED`，Sources 却引 `enums.mjs:1-17` | `run-core-.../enums.mjs:6,8` 明有 `ERR_INTERNET_DISCONNECTED=83`、`PUPPETEER_IS_NOT_EXECUTABLE=85`。此表独立于 §3 表（后者 3738-3745 列全 0/81-85），前八节未记 |
| J6 | 🟡 低 | **全文从不记录退出码 86（LLM_UNAVAILABLE）** | §3 退出码表 3738-3745 只到 85，Sources 引 `auto-start-chat.ts:1-9`（含定义 86 的第 8 行）；全文 grep `LLM_UNAVAILABLE`/`code 86`/`CANNOT_FIND_A_USABLE_MODEL` 零命中 | `auto-start-chat.ts:8` `LLM_UNAVAILABLE=86`，live 退出点 `READ_NO_REPLY..._MAIN/index.ts:808`。前文仅把 86 作为「LLM 管线遗漏」记，未点明它在退出码表中的缺位＋Sources 区间含该行 |
| J7 | 🟡 低 | **渲染层 Vite 插件误列 `auto-import, components`** | 行 8412「Renderer Process: …Vite plugins (auto-import, components, UnoCSS)」| `electron.vite.config.ts:35-41` rendererPlugins 只注册 `vue()`+`UnoCSS()`；`unplugin-auto-import`/`unplugin-vue-components` 虽装在 `package.json:82,84` 却**未接入配置**（装而未用）。与 deepwiki 自己的 §10 表行 1193（只列 vue()/UnoCSS()/alias）矛盾 |
| J8 | 🟡 低 | **RunningOverlay 的 README 引用张冠李戴** | 行 505-507 称「Running Status Overlay…todo/pending/fulfilled/rejected」引 `README.md:157-159` | `README.md:157-159` 实为「下载 Debugtron 调试本程序、查看日志」，与 RunningOverlay 毫无关系；该断言仅由同引的 `RunningOverlay/index.vue:1-234` 支撑，README 锚为错配 |
| J9 | 🟡 低 | **窗口/流程图节点路径 `LAUNCH_DAEMON/index.ts` 不存在** | 行 1243 | 实为单文件 `flow/LAUNCH_DAEMON.ts`（无目录）；`launchDaemon()` 本体在 `OPEN_SETTING_WINDOW/launch-daemon.ts:24`。§2.1 行 910 引对了→内部矛盾 |
| J10 | 🟡 低 | **prerequisite-check 状态图步骤 id 伪造** | 行 1927 节点 `check-browser`/`check-cookie` | 实际 id 为 `puppeteer-executable-check`/`basic-cookie-check`/`login-status-check`/`worker-launch`（`GEEK_..._MAIN/index.ts:71-93`；第四节 C 曾列这些真 id，此为图侧的错标）|
| J11 | 🟡 低 | **sqlite 保存时序图伪造返回值 `mid`** | 行 2363 `DB-->>Handler: mid` | `saveChatStartupRecord` 存 `ChatStartupLog` 且返回 void；`mid` 是 `ChatMessageRecord` 字段，与此流程无关（`handlers.ts:245-268`）|
| J12 | 🟡 低 | **聊天抽取图节点选择器 `.__vue__.list$` 用错流程** | 行 4491 | 本提醒流程中 `saveCurrentChatRecord` 读 `.message-content .chat-record`→`.__vue__.records$`、`.chat-conversation .chat-record`→`.__vue__.boss`；聊天列表遍历用 `.main-wrap .chat-user`→`.__vue__.list`（`READ_NO_REPLY..._MAIN/index.ts:139-169,493-498,607`）。承接第一节行 50 的 list$/list 混淆，此为图侧又一实例 |
| J13 | 🟡 低 | **§9.1 MainLayout 图节点 `GlobalConfigPart.vue` 拼写与真实文件不符** | 行 7524 | 真实文件是拼写错误的 `GlabalConfigPart.vue`；改「正」后的 `Global` 拼写匹配不到任何文件（doc 自身源清单 7453 用的是错拼）→内部不一致 |

### B. 新增遗漏

- **J14 🟡 低** preload 实际只暴露 `@electron-toolkit/preload` 的完整 `electronAPI`（挂 `window.electron`）＋一个**空** `api = {}`（挂 `window.api`）（`preload/index.ts:5,12-13`）；deepwiki 多处（行 180/1014/8413）称其暴露「limited APIs / limited Node.js APIs」措辞偏松——实为整套 electronAPI 且自定义 api 为空，renderer 全部 IPC 走 `window.electron.ipcRenderer`。

### 去重说明（同根不同图）

- 行 5123/6035/5204/4347 是 resume/llm 保存·加载数据流的**另外 4 张 mermaid 图**，均携带已记录的「`read/write-storage-file` vs 实为 config 文件夹的 `save-llm-config`/`save-resume-content`」错（第一节行 39/40、G2、第八节 I4 已就 prose 记录）——此处仅补记这些错误在图中的额外落点，不另立新条。
- 行 3344/3361（§3.2 Stage-2 公司子图 `MatchBL-->|Yes| Skip`）同第一节行 36「短路 vs 收集全部理由」根因，仅为子图落点。

### 收敛判断

**长尾进一步收窄。** 本轮把「配置/提示词模板值」「退出码空间」两面确认为准确且完整（模板面零新增），117 张 mermaid 图约 90% 准确；新增以**局部被捏造的图边/标签**（J1-J4）和**两张退出码表的漏列**（J5/J6）为主，无新系统性问题、无主干推翻。至此三轮（七/八/九）的新增已稳定收敛为「图表局部错 + 表格漏列 + 边角遗漏」三类长尾。建议：若后续要以代码为准重画图，优先修正 J1-J4 这批被捏造的关键边；退出码表按 J5/J6 补全 83/85/86。

---

## 十、第九次收敛复核补充（2026-07-18，四代理分区独立核对 + 对前文自身三处 over-report 的更正）

> 说明：本轮按四分区各派独立代理逐文件重核（CLI 核心 / Electron UI·IPC·pm / 数据层字段级·worker_threads·§8 / leaf 包·构建·CI·渲染层）。**先决核验**：`c4ebdb0..HEAD` 至今仅改 `docs/`、`openspec/`、`.claude/`、`.gitignore`、`CLAUDE.md`，**源码零改动**——故前九节所有针对 `c4ebdb0` 的结论对当前 HEAD 全部仍成立。结论：**前九节主干与结论无一被推翻**；四代理各自范围内均独立判「已收敛」。本轮实质产出有二：(A) 对前文自身**三处 over-report** 的更正（deepwiki 实际已记录该逻辑，见上 K-fix1/K-fix2/K-fix3，已就地改原文）；(B) 若干**全新长尾**冲突/遗漏（下 K1–K7）。下列均已主审亲验：deepwiki 2966-2978 / 3385 / 6109 三处 over-report、DB-query IPC 表漏 2 handler、`pageGotten` tap 写 HIRING、`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 集合成员、`isAlreadyRunning` 幂等守卫、dingtalk `dayjs` 未声明依赖、提醒 worker bootstrap 启动参数。

### 前文自身更正（本轮发现，已就地修改原文）

- **K-fix1**（更正第三节 C「配置迁移」bullet）：原「前文…未提这个启动迁移」隐含 deepwiki 亦无——**不成立**。deepwiki §7 行 6109 已描述该启动迁移（引 `runtime-file-utils.mjs:45-113`）。仅剩 `expectJobRegExpStr→三正则`（`:82-96`）与补写空 `fieldsForUseCommonConfig:{}`（`:114-119`）两处子细节 deepwiki 未覆盖。
- **K-fix2**（更正第四节 C「工作经验归一化」bullet）：`应届生/在校生→在校/应届` **不是** deepwiki 遗漏——deepwiki §3.2 行 3385 已明确记录。应整条降级。
- **K-fix3**（更正第五节 B「E5」）：E5 原文「deepwiki + 前四节均无」中的「deepwiki 均无」**不成立**——deepwiki §3.1 行 2966-2978 已描述 `expect` 源运行期扇出（含 `:nth-child` 语法）。E5 准确定位应为「本审计前四节未展开」，非 deepwiki 遗漏。

> 教训：前文数轮把「本审计前几节未记」与「deepwiki 未记」混写为「两份文档 + 前 N 节均无」，导致三处把 deepwiki 实际已有的描述误列为 deepwiki 遗漏。本轮已逐条以 deepwiki 行号纠正；后续新增遗漏项须分别标注「deepwiki 侧」与「本审计侧」的覆盖状态。

### A. 新增矛盾（deepwiki 错，前九节亦漏）

| # | 严重度 | 问题 | 文档 | 代码实际 |
|---|--------|------|------|----------|
| K1 | 🟠 中 | **§2.2「Database Query IPC Handlers」表漏 2 个真实 handler + Sources 锚错**（区别于第五节 E1 的「Complete IPC Handler Registry」表，此为另一张 DB 专用小表）| 行 1504-1511，仅列 `get-auto-start-chat-record`/`get-job-library`/`get-boss-library`/`get-company-library` 四项，Sources 引 `ipc/index.ts:499-518` | 实际另有 `get-mark-as-not-suit-record`（`ipc/index.ts:306`）与 `get-job-history-by-encrypt-id`（`:413`）两个 DB-query handler 未列；且真实注册区间为 `:302-320` 与 `:413`，引用的 `:499-518` 实为 LLM-config-test 区（E1 已记）。E1 的漏列清单不含此二者，故为全新 |
| K2 | 🟡 低 | **§2.2 该表把查询实体标为基表，实际查的是视图实体** | 行 1506-1509 标 `ChatStartupLog`/`JobInfo`/`BossInfo`/`CompanyInfo` | worker 实际 `getRepository(V*).findAndCount` 查 5 个**视图**实体 `VChatStartupLog`/`VMarkAsNotSuitLog`/`VJobLibrary`/`VBossLibrary`/`VCompanyLibrary`（`OPEN_SETTING_WINDOW/utils/db/worker/index.ts:47,72,96,119,142`）。图表列域表非查询视图，属简化误差 |
| K3 | 🟡 低 | **§7 配置数据流 mermaid 把保存边误标 `fs.writeFileSync`** | 行 6062 边 `FileUtils -->|fs.writeFileSync| StorageDir` | `writeStorageFile` 恒用异步 `fsPromise.writeFile`（`runtime-file-utils.mjs:238-251`），`writeConfigFile` 默认亦异步；同步 `writeFileSync` 只用于 init 期的 `ensureStorageFileExist/ensureConfigFileExist`（`:29-44`）。IPC 保存路径无同步写。mermaid 标签 nit |
| K4 | 🟡 低 | **§10 依赖表把 laodeng「Primary Dependencies」标为 `puppeteer-extra`** | 行 8342 | 插件运行期基类实 `require("puppeteer-extra-plugin")`（`laodeng/index.js:3`），二者 `package.json:11-12` 均声明；至多为「primary」归属不准，属表格简化容差内（低置信）|

### B. 新增遗漏（代码有实质逻辑，deepwiki + 前九节均无）

- **K5 🟠 中** **`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 集合成员与「重启不对称」从未枚举**：`run-common.ts:38-42` 该集合恰为 `{85 PUPPETEER_IS_NOT_EXECUTABLE, 82 LOGIN_STATUS_INVALID, 86 LLM_UNAVAILABLE}`；daemon 再并入 `{0}` 且仅当 `!set.has(code)` 才重启（`pm/daemon.js:249-253,287,304`）。**行为后果**：worker 退出码 **83（ERR_INTERNET_DISCONNECTED）与 84（ACCESS_IS_DENIED）会每 2000ms 自动重启**，而 82/85/86 放弃——此不对称两文档均无。第一节行 46 只记「env var 在此被 set、退出码 0 恒不重启」，未列集合成员与重启不对称。deepwiki 行 1915 仅泛述机制。
- **K6 🟠 中** **每模式单 worker 幂等守卫**（`run-common.ts:25-34`）：spawn 前先 `get-status` 问 daemon，若已有同 `workerId`(==mode) worker 在跑，则**跳过 spawn**、用 minimist 从其现有 `args` 解析出 `run-record-id`、返回 `{isAlreadyRunning:true}`；daemon 侧 `workers.has(workerId)` 再独立复守（`pm/daemon.js:193-196`）。全文 grep `isAlreadyRunning` 零命中；「已在运行→复用现有 run-record、不重复 spawn」路径两文档 + 前九节均无。
- **K7 🟠 中** **`pageGotten` tap 是第 3 处 `JobHireStatus.HIRING` 写入方**：`sqlite-plugin/src/index.ts:107-111` 拦截 `job/detail.json`（code===0）时除 `saveJobInfoFromRecommendPage` 外，另写 `saveJobHireStatusRecord({hireStatus: JobHireStatus.HIRING})`。§2.6/§2.3 只把该 tap 描述为「保存岗位详情」，漏此 HIRING 写；第五节 E-fix1 的 HIRING 写入方清单（`LAUNCH_BOSS_SITE`、`READ_NO_REPLY`）与第六节 F1（`jobDetailIsGetFromRecommendList` tap，`:221-227`）均未含此 `pageGotten`（`:107`）处。

### C. 边角/低置信（列以备查，不单独立severity条）

- **K8 🟡 低** 公共 IPC handler `update-window-size`/`get-os-platform`（`initPublicIpc.ts:15-31,77-79`）deepwiki 全文零命中（性质并入 E1「registry 不完整」的既有结论，仅补两个具体漏项）。
- **K9 🟡 低** 提醒 worker 浏览器启动参数（`READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap.ts:14-22`）：`headless:false`/`ignoreHTTPSErrors:true`/视口 `1440×800`/`devtools:(dev)`——与 O1 记的 CLI 路径 `1440×760` 为**不同文件不同高度**，且多一个 `devtools`-in-dev 项。近似 O1，故并入不另立。

> **附带真实 bug（非文档问题，供修复参考，同前文附带 bug 类）**：`dingtalk-plugin` **运行期用 `dayjs` 却未声明依赖**——`index.mjs:2,17,27` `import dayjs`，但 `dingtalk-plugin/package.json:12` `dependencies:{}` 为空，仅因根 `node-linker=hoisted` 从根依赖（`package.json:16`）提升 `dayjs` 才能解析；严格/隔离 linker 下会断裂。deepwiki 依赖表 dingtalk 行 8344 标「(none)」与 manifest 一致但与代码不符——属代码缺陷，非文档冲突。

### 收敛判断

**本审计确认已收敛（第 10 轮）。** 四代理分区独立核对后，前九节主干结论无一被推翻；本轮实质产出为对前文自身三处 over-report 的更正（K-fix1/2/3，deepwiki 实已记录）＋ 7 条全新长尾（仅 K1/K5/K6/K7 为中等，且均为「专用小表漏列 / 退出码集合与重启不对称 / 单 worker 幂等守卫 / 第 3 处 HIRING 写入方」这类边界行为，无新系统性问题）。**冲突面持续稳定**，剩余为可选低优先填充。既有核心结论不变：以代码为准重梳 §2.2 IPC / §3.2 过滤 / §4.2 LLM 高风险章节。

---

## 十一、第十次收敛复核补充（2026-07-18，两代理：§4.2 LLM 高风险章逐行 + 完整性批判扫描）

> 说明：本轮两代理分别做：(1) deepwiki §4/§4.1/§4.2/§4.3/§2.4 **逐行**对照代码（提醒管线，声明的最高风险章）；(2) **完整性批判**——普查从未被 deepwiki 提及且前十轮未记的源文件，＋抽验前轮未单独核过的 12 张图/表。结论：**前十节主干无一被推翻**，两代理均判「已收敛」。**两代理独立命中同一条新中等冲突**（提醒 worker 恢复路径被张冠李戴给 `CookieInvalidHandlePlugin` ＋引错 worker 文件），互证为真。§4.4 配置默认表、5 个预设、`llm.json` schema、`RequestSceneEnum`、gpt 请求参数、`messageForSaveFilter`、抽验 10/12 张图均确认准确。下列已主审亲验：deepwiki 433 点名占位符、提醒 worker 零 `CookieInvalidHandlePlugin` 引用、`number.mjs` null→±∞ 语义。

### 前文自身更正（本轮发现，已就地修改原文）

- **K-fix4**（更正第一节遗漏「LLM 提醒管线」行 66）：原「占位符 `__REPLACE_REAL_RESUME_HERE__` … 未点名」中「未点名」**不成立**——deepwiki 行 433 已逐字点名（「injecting the resume into a prompt template using the `__REPLACE_REAL_RESUME_HERE__` placeholder」）。该条其余论断（deepwiki 只记 rechat/resume 模板、漏第二个 open 模板、漏 `RESUME_PLACEHOLDER_NOT_EXIST` 抛错）仍成立。

### A. 新增矛盾（deepwiki 错，前十节亦漏）

| # | 严重度 | 问题 | 文档 | 代码实际 |
|---|--------|------|------|----------|
| K10 | 🟠 中 | **提醒 worker 的恢复/校验/退出码被张冠李戴给 `CookieInvalidHandlePlugin` ＋引错 worker 文件**（区别于 E6：E6 只把提醒 worker 的内联守卫记为**遗漏**；此为 deepwiki **正面误述**——把它不用的插件/别的 worker 的文件当成它的恢复路径。**两代理独立命中**）| §4「Error Handling and Recovery」行 4611-4617（称 `CookieInvalidHandlePlugin` 拦 `cookieWillSet/userInfoResponse` 触发 `loginWithCookieAssistant`，Sources 引 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:30-37,129-168`）；§4.1 复述（行 4787/4811-4813/4817-4820/4822-4831 引 `GEEK_..._MAIN/index.ts:52-102,134-155`）；且把 `cookie-invalid-handle-plugin.ts` 列为 §4/§4.1 的「Relevant source file」（行 4407/4633）| 提醒 worker `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts` **从不 import/apply `CookieInvalidHandlePlugin`**（该目录 grep 零命中；其 `bootstrap.ts` 仅 `initPuppeteer()+launch()` 无插件/hooks）；它直接 import `loginWithCookieAssistant`（`index.ts:40`）并在**自有 mainLoop 内联**处理登录失效（`:304-341,370-405`）＋自有浏览器检查（`:721,728`）＋自有退出码映射（`:781-808`，其集合含 `ACCESS_IS_DENIED=84`(`:788`) 与 `LLM_UNAVAILABLE=86`(`:808`)——后者所引的 auto-chat worker 根本不发）|
| K11 | 🟡 低 | **§4.3 `throttleIntervalMinutes` 约束锚指向错误函数**（系统性行锚问题新实例，类比 F2/G5/I3）| 行 5555「min 3，`ReadNoReplyReminder.vue:479-486` 上 blur 强制」| `:479-486` 实为纯数字表单校验器；真正 min-3-on-blur 是 `handleThrottleIntervalMinutesBlur`（`ReadNoReplyReminder.vue:699`，模板 `:min="3"`/`@blur` 在 `:260/:263`）。逻辑存在，锚错位 |

### B. 新增遗漏（代码有实质逻辑，deepwiki + 前十节均无）

- **K12 🟡 低** **`packages/utils/number.mjs` 的 `hasIntersection` 及其 `null→±∞` 归一化语义** deepwiki 全文零命名（按文件/函数名）：`number.mjs:6-7` 把开区间边界 `null/undefined` 归一为 `-Infinity/+Infinity`，故半开的期望薪资区间恒与岗位区间相交——薪资匹配（`index.mjs:42,995,1007`）的载重逻辑。C6 只在描述薪资公式时顺带提 `hasIntersection`，未记该函数/文件本身及其 ±∞ 语义。
- **K13 🟡 低** **渲染层跨组件事件总线 `mittBus`**（`renderer/src/utils/mitt.ts:1-3`）deepwiki + 前十轮零命中：`auto-start-chat-with-boss-config-saved` 事件由 `GeekAutoStartChatWithBoss/index.vue:2138,2197` 发出、由 `ReadNoReplyReminder.vue:440-442` 消费以在自动开聊配置保存后重新拉取配置——整条跨页配置同步机制无描述。
- **K14 🟡 低（琐碎）** `common/utils/performance.ts` 的 `measureExecutionTime`（计时包装器，包裹全部 6 个 DB-worker 查询 `OPEN_SETTING_WINDOW/utils/db/worker/index.ts:48,73,97,120,143,157`）、`utils/legacy-path.mjs` 的 `get__filename/get__dirname`（ESM `__dirname` 垫片，CLI 消费）——两文档均零命中，属微型 helper，列以备查。

### 收敛判断

**本审计确认已收敛（第 11 轮）。** 两代理独立逐行/普查后，前十节主干无一被推翻；本轮实质产出为 1 条新中等冲突（K10，且两代理互证）＋ 1 条自身 over-report 更正（K-fix4）＋若干低severity/微型遗漏（K11-K14）。K10 与 E6 互补：**E6 记「§4.2 漏描提醒 worker 守卫」，K10 记「§4/§4.1 正面把它误述为 `CookieInvalidHandlePlugin` ＋引错 worker 文件」**——同一主题的遗漏面与误述面至此均已覆盖。完整性批判确认「载重逻辑的文档覆盖已实质完整」（仅 4 个从未提及文件，最重者 `number.mjs` 亦仅中低价值），图表 ~90% 准确的结论再获 10/12 抽验支持。**冲突面已充分稳定；连续多轮新增均为长尾细化＋对本审计自身早期把"本审计未记"误写成"deepwiki 未记"的更正，无新系统性问题、无主干推翻——可停止迭代。** 既有核心结论不变：以代码为准重梳 §2.2 IPC / §3.2 过滤 / §4.2 LLM 高风险章节。

---

## 附：已核对为准确的部分（无需改动）

工作区包名与包间依赖、版本号（Electron 39.2.7 / Pinia ^3.0.2 / Element Plus ^2.8.4 / Vue ^3.4.15 / puppeteer 24.19.0 / stealth 2.11.2 / better-sqlite3 12.6.2 / typeorm 0.3.28 / tapable ^2.2.1）、pnpm engine `>=8.15.9 <9.0.0`、GA4 Measurement Protocol 分析、`.npmrc` 镜像与 `node-linker=hoisted`、退出码（`LOGIN_STATUS_INVALID=82`/`PUPPETEER_IS_NOT_EXECUTABLE=85`、`AUTO_CHAT_ERROR_EXIT_CODE` 81-85）、`sqlite-plugin/src/enums.ts` 各枚举值、6 个迁移文件名与用途、`getBossInfoIfIsEqual` 等变更检测字段、5 个视图实体的 JOIN 结构、路由表 §9.1 主体、MainLayout 导航分组、`~/.geekgeekrun` 配置/存储文件清单与 §7 函数行号、cookie 采集流程（§5）、`checkCookieListFormat`、GPT 请求参数（temperature 0.1 / max_tokens 100）、`resumeContentEnoughDetect >800 字符`、sage-time 默认值（100/15/enabled）等——均与代码一致。

> 两个无源码包 `packages/boss-auto-browse-and-chat`、`packages/run-core-of-boss-auto-browse` 仅含 `node_modules/`，被 pnpm `packages/*` glob 跳过；文档未声称其存在，故无矛盾。
