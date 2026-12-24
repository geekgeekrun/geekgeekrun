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
| KI-1 | 🔴 高 | CLI `pnpm start` 插件注册即崩溃 | FIXED | `fix-cli-plugin-hook-registration`（archive/2026-07-18） |
| KI-2 | 🟠 中高 | block-set 键身份不一致，去重可能失效 | FIXED（部分为误报，见正文） | `fix-block-set-dedup`（archive/2026-09-27） |
| KI-3 | 🟡 中低 | dingtalk-plugin 幽灵依赖 dayjs | FIXED | `fix-block-set-dedup`（archive/2026-09-27） |
| KI-4 | 🟡 低 | 更新轮询间隔疑似笔误 | 已消歧（行为未变，待产品确认） | 见正文 |
| KI-5 | 🟢 低 | error 日志被误标为 `[warn]` | FIXED | `fix-block-set-dedup`（archive/2026-09-27） |
| KI-6 | 🟡 低 | 更新检查在 win32/linux 多同后缀资产时静默不更新 | FIXED | `fix-block-set-dedup`（archive/2026-09-27） |
| KI-7 | 🟢 低 | `waitForPage` 命中后未 break，可能对更低索引页重复 resolve | FIXED | `migrate-read-no-reply-reminder`（archive/2026-09-02） |
| KI-8 | 🟢 低 | `formatStaticCombineFilters(undefined)` 抛 `SyntaxError` | FIXED | `fix-block-set-dedup`（archive/2026-09-27） |
| KI-9 | 🟡 中低 | geek-auto 隐式依赖 `@geekgeekrun/sqlite-plugin`（未声明） | FIXED | 声明补齐；幽灵依赖全量补齐见 `2026-09-27` 的整洁度提交 |
| KI-10 | 🟢 低 | find-chrome-bin 版本正则认不出 Chrome for Testing（POSIX） | 判定暂不修（职责边界） | 见正文 |
| KI-11 | 🟠 中高 | 落库失败处置策略从未定过，客户端抛异常沿 hook 链冒泡 | FIXED（2026-11-22） | 见正文（丢弃并记录） |
| KI-12 | 🟠 中高 | MCP 不是真会话（未接 WS），被 SIGKILL 时其任务无人回收 | FIXED（2026-10-25） | 见正文（WS 会话 + 入口 E2E） |
| KI-13 | 🟠 中高 | 熔断的「征询用户」整条链路未接通，实际是静默自动重启 | 已随机制移除（2026-10-24） | 见正文 |
| KI-14 | 🟡 中低 | 写入端点无 workerId 归属校验（设计要求，未实现且未记录） | OPEN | — |
| KI-15 | 🟡 低 | 依赖下载仍用数字退出码 80，未转为退出原因上报 | FIXED（2026-11-22） | `migrate-download-dependencies-to-ipc` |
| KI-16 | 🟡 低 | 10 份主 spec 的 Purpose 仍是 baseline 归档时的 TBD 占位 | OPEN | — |
| KI-17 | 🟠 中高 | 开发模式下派生助手窗口得到空壳 Electron（入口参数的环境变量从无写入方） | FIXED | `fix-standalone-assistant-wiring`（archive/2026-10-01） |
| KI-18 | 🔴 高 | `ipcMain.off(channel)` 少传 listener 必抛，cookie/浏览器助手的 IPC 一个都没注册上 | FIXED | `fix-standalone-assistant-wiring`（archive/2026-10-01） |
| KI-19 | 🔴 高 | 独立助手进程没注册公共 IPC，`write-storage-file` 等通道无 handler | FIXED | `fix-standalone-assistant-wiring`（archive/2026-10-01） |
| KI-20 | 🟠 中高 | 独立助手保存后不关窗，进程不退出、发起请求的任务永远挂着 | FIXED | `fix-standalone-assistant-wiring`（archive/2026-10-01） |
| KI-21 | 🔴 高 | 已有任务在跑时点「开始」什么也没启动，而界面照旧显示「正在运行中」 | FIXED | 见正文 |
| KI-22 | 🟠 中高 | 任务运行态快照（runtimeStorage）整条链路是死的，界面恢复不出进度 | FIXED | 见正文 |
| KI-23 | 🟠 中高 | 休眠后 worker 卡在 Puppeteer 超时却不退出，长期占住任务名 | FIXED | 见正文（任务心跳 + 失能回收） |
| KI-24 | 🔴 高 | 开了薪资筛选又没填城市 ⇒ 列表里每个岗位都被预屏蔽，一个也投不出去 | FIXED | `fix-city-prefilter-and-salary-bounds`（archive/2026-10-02） |
| KI-25 | 🟠 中高 | 页面拿不到活跃时间（null/undefined/枚举外文案）时，活跃度判定被整个跳过 | FIXED | `fix-unknown-boss-activeness`（archive/2026-10-02） |
| KI-26 | 🟠 中高 | 登录浏览器子进程退出时往已销毁的助手窗口发消息（Object has been destroyed）；重复启动时旧进程的迟到退出还会抹掉新进程句柄 | FIXED | 见正文 |
| KI-27 | 🔴 高 | 外部终止（任务管理器「退出」）worker 被记成「正常退出」且不重启：Electron 收到 SIGTERM 默认以 0 退出 | FIXED | 见正文 |
| KI-28 | 🟡 低 | macOS 上无界面的进程（守护进程、任务 worker 等）启动后在 Dock 里冒出 Electron 图标 | FIXED | 见正文 |
| KI-29 | 🔴 高 | 浏览器启动失败时 worker 固定 5 秒无限重试，且每次失败泄漏一个临时 profile 目录 | FIXED | 见正文 |
| KI-30 | 🔴 高 | MCP 入口层三处 bug（ESM `__dirname` / 锁文件读 `os.tmpdir()` / 拉起路径少一层）：启动即崩或永远连不上 daemon | FIXED（2026-10-25） | 见正文（入口 E2E） |
| KI-31 | 🟠 中高 | MCP `start_task` 接受任意 `command` / `args`，是规范禁止的「任意命令执行」逃生舱 | FIXED（2026-10-25） | 见正文（已知 worker 白名单） |
| KI-32 | 🟠 中高 | daemon `dist/index.js` 只有导出、没有启动逻辑：`pnpm start` 立即以 0 退出，MCP 自动拉起也失败 | FIXED（2026-10-25） | 见正文 |
| KI-33 | 🔴 高 | 配置页保存时主进程按字段白名单写 `boss.json`，漏了 `jobFilterMatchType` / `jobFilterLlmPrompt`：选了 AI 匹配、填了 Prompt，保存后全部丢失，运行时永远走正则 | FIXED（2026-10-27） | 见正文 |
| KI-34 | 🟡 低 | daemon 的 CORS 只放行 `GET,POST,OPTIONS`：dev 模式（页面来源 `http://localhost:5173`）下，筛选历史「删除历史」/收藏「取消收藏」的 DELETE 在 preflight 被拦 | FIXED（2026-10-27） | 见正文 |
| KI-35 | 🟠 中高 | AI 筛选把「要求月薪 40K以上、职位 20-40K」判成薪资不符：两阶段 system 没写区间相交口径，比确定性筛选更严 | FIXED（2026-11-22） | 见正文 |
| KI-36 | 🟠 中高 | 预览页全屏弹窗被吸顶搜索条压住：sticky 滚动容器创建独立 stacking context，遮罩与毛玻璃盖不住搜索/筛选条 | FIXED（2026-11-22） | `refine-prompt-wizard-and-ai-preview` |
| KI-37 | 🟠 中高 | 开发态 mock 预览读库依赖 sqlite3 CLI：Windows 缺失时静默回退随包 62 条，与正式包数据不一致 | FIXED（2026-11-22） | `refine-prompt-wizard-and-ai-preview` |
| KI-38 | 🟡 低 | Prompt 生成向导的活跃度初值固定为「不筛选」，与配置页默认「本月活跃」不一致 | FIXED（2026-11-22） | `refine-prompt-wizard-and-ai-preview` |
| KI-39 | 🟡 低 | 正则模式下职位详情仍展示缓存里的 AI 判定区块 | FIXED（2026-11-22） | `refine-prompt-wizard-and-ai-preview` |
| KI-40 | 🟡 低 | 「不合适」原因里的职位项引用职位名称（含公司/地点后缀），应为职位类型 | FIXED（2026-11-22） | `refine-prompt-wizard-and-ai-preview` |
| KI-41 | 🟡 低 | mock 页首屏 `previewFor(null)` 渲染报错，导致 ref 初始化被跳过 | FIXED（2026-11-22） | `refine-prompt-wizard-and-ai-preview` |
| KI-42 | 🟠 中高 | 禁止 Esc 关闭模态框后，历史/收藏抽屉的 E2E helper 仍按 Esc 关抽屉，相关用例会超时失败；模态框不变量承诺的代表 E2E 也随向导改独立窗口被删且未补 | FIXED（2026-11-22） | `harden-modal-dismissal` |
| KI-43 | 🟡 低 | AI 评估预检不查详情缓存：列表命中且决策为 match 的职位一律算作新详情调用，全量命中时确认框仍显示「缓存命中 0、详情 5 次」 | FIXED（2026-11-22） | `fix-ai-preflight-cache-count` |
| KI-44 | 🟠 中高 | 模拟运行逐个职位处理时每 1–2 分钟抛一次 `TimeoutError: Timed out after waiting 30000ms`，被主循环捕获后重启浏览器：看起来像中断，实际每次重来 | FIXED（2026-11-22） | 见正文 |
| KI-45 | 🟠 中高 | AI 筛选把区间相交的工作经验判成不符合：用户要求 2-10 年、职位 1-3 年，被按「上限低于下限」误杀 | FIXED（2026-11-22） | `fix-ai-filter-experience-and-direction` |
| KI-46 | 🟠 中高 | AI 筛选只看职位类型/名称匹配：描述实际指向另一职业方向（游戏客户端标成前端）仍被开聊 | FIXED（2026-11-22） | `fix-ai-filter-experience-and-direction` |
| KI-47 | 🟠 中高 | AI 模式下 mock 预览页仍用 `boss.json` 的结构化条件给城市/薪资/经验等字段上色：Prompt 含杭州但 `expectCityList` 不含时被误标红，与「AI 通过」矛盾 | FIXED（2026-11-22） | `fix-ai-preview-field-highlight` |
| KI-48 | 🟡 低 | MCP 读不到任务结束后的退出原因：`worker-exited` 只经 WS 广播且随即从 daemon 内存删除，`get_task_status` 在任务退出后返回 404 | FIXED（2026-11-22） | `harden-mcp-boundary-and-exit-visibility` |
| KI-49 | 🟠 中高 | BOSS 线上「已向BOSS发送消息」弹窗类名与 mock 不同，开聊后弹窗不关闭，下一轮点击被遮罩拦住 | FIXED（2026-12-13） | 见正文 |
| KI-50 | 🟠 中高 | 运行浮层可无限停在「启动子进程」：worker 与守护进程握手单次失败不重试，启动链路的 HTTP 请求也无超时 | FIXED（2026-12-13） | 见正文 |
| KI-51 | 🟠 中高 | 暗色模式启动/开窗时先闪过几帧亮白屏幕：首帧渲染早于 `useColorScheme` 应用且 BrowserWindow 默认白色背景 | FIXED（2026-12-25） | `add-appearance-theme`（任务 5.3） |

> KI-6 ~ KI-8 由 `add-testing-infrastructure` 变更编写单测时发现，当时**用测试锁定现状**（断言当前行为，未改产品源码）。KI-5 亦在该变更中被单测复现确认。
> 2026-09-27 修复这几条时，那些「锁定现状」的断言已一并改为断言修复后的行为——否则它们会把缺陷永久钉住。
> KI-9 由 `pilot-playwright-migration` 试点独立运行登录采集时发现。

---

### KI-1 · CLI `pnpm start` 插件注册即崩溃 🔴 · ✅ FIXED

> 已修复：变更 `fix-cli-plugin-hook-registration`（`openspec/changes/archive/2026-07-18-fix-cli-plugin-hook-registration/`）。
> 在 CLI `main.mjs` 补齐 `jobDetailIsGetFromRecommendList` / `jobMarkedAsNotSuit` 两个 hook（对齐 UI worker），并向 `auto-chat-core` 新增「mainLoop hook 接口契约完整性」requirement 防回归。

- **位置**：`packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:49-65`；`packages/sqlite-plugin/src/index.ts:216,239`
- **问题**：CLI 的 `hooks` 对象未定义 `jobDetailIsGetFromRecommendList` 与 `jobMarkedAsNotSuit`，但 `initPlugins(hooks)`（`main.mjs:65`，在 `mainLoop` 之前）会调用 `SqlitePlugin.apply(hooks)`，其中 `hooks.jobDetailIsGetFromRecommendList.tapPromise(...)` 对 `undefined` 取属性 → 立即抛 `TypeError`。此二 hook 仅在 UI worker（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:111,114`）定义。
- **影响**：文档标称的主 CLI 入口 `pnpm start` 一启动即崩，daemon 陷入重启死循环。纯 CLI 用法当前不可用。
- **⚠️ 触发条件（陈旧 dist 会掩盖）**：`sqlite-plugin` 消费的是编译产物 `dist/index.js`。若本地 `dist` 陈旧（早于源码移除守卫的版本），其 `apply()` 对每个 hook 都有 `if (hooks.X)` 防御守卫，缺 hook 也**不崩**——会掩盖本缺陷。但源码 `src/index.ts` 已移除全部守卫，**一旦重新编译 sqlite-plugin**（`postinstall` 的 build、UI 构建脚本 `run-build-workspace-deps.mjs`、或手动 `pnpm --filter @geekgeekrun/sqlite-plugin build`），dist 与源码一致后 KI-1 即真实触发。复现/验证前务必先重建 `dist`。
- **修复**：已在 CLI `main.mjs` 的 `hooks` 中补齐这两个 `AsyncSeriesHook`（对齐 UI worker）。验证：以 CLI hooks 集调用真实 `SqlitePlugin.apply()`（基于重建后的 dist），修复前抛 `TypeError`、修复后正常。

### KI-2 · block-set 键身份不一致，去重可能失效 🟠 · ✅ FIXED（**原记载一半是误报**）

> **更正（2026-09-27 核实）**：本条原有两个主张，只有第二个成立。
>
> **主张一「读写键身份不一致」是误报。** 读侧的 `it.encryptBossId`（推荐列表项）
> 与写侧的 `targetJobData.jobInfo.encryptUserId`（岗位详情）**是同一个 boss 身份**
> 在两种载荷形状下的不同字段名——持久层 `persistence-write.service.ts:74,94,152`
> 明确做 `boss.encryptBossId = jobInfo.encryptUserId`，这就是二者等价的证据。
> 而且岗位详情载荷上**根本没有** `encryptBossId` 字段，按原「修复方向」把三处写入
> 改成 `encryptBossId` 会写入 `undefined`，**把本来能用的去重改坏**。故不采纳。
>
> **主张二「`:1484` 跨键域 `.includes`」成立，已修。** 该处把存岗位 id 的
> `blockJobNotSuit` 与存 boss id 的 `blockBossNotActive` 摊平进一个数组，
> 统一拿岗位 id 去 `.includes`——boss 那半边永远不可能命中，
> 「该 boss 不活跃」这条判定实际上从未生效。现已按各自键域分开判定。
>
> **另外修了一个比本条严重得多、且当时未被记录的问题**：跨轮次记忆回灌
> （`sqlite-plugin` 的 `mainFlowWillLaunch`）在 P9 端点化时被改成了 stub，
> 导致**每一轮都从空屏蔽集合开始**——对 30 天内已聊过的 boss 重复开聊。
> 详见 `fix-block-set-dedup`。


- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs`
  - 读侧（检查）：`:1013-1014` 用 `it.encryptBossId`
  - 写侧（运行期写入）：`:1199`（`blockBossNotActive`）、`:1492`、`:1564`（`blockBossNotNewChat`）均写 `targetJobData.jobInfo.encryptUserId`
  - `:1484` 把 `blockBossNotActive`（存 user/boss id）并入对岗位 id `encryptId` 的 `.includes` 判定，键域进一步混淆
  - DB 启动播种：`packages/sqlite-plugin/src/index.ts:206,210` 刻意转成 `encryptBossId`，与读侧一致
- **问题**：读侧与 DB 播种用 `encryptBossId`，运行期写侧用 `encryptUserId`。若 `encryptUserId !== encryptBossId`，本轮刚拉黑的 boss 在后续列表判定中不被识别。
- **影响**：去重失效 → 对同一 boss 重复开聊 / 重复处理。
- **佐证**：DB 播种与读侧的 canonical key 均为 `encryptBossId`，`openspec/specs` 的去重意图亦以此为准；写侧的 `encryptUserId` 应统一为 `encryptBossId`。
- **修复方向**：将三处写入统一为 `encryptBossId`；厘清 `:1484` 处 block-set 与岗位 id 的键域，避免跨域 `.includes`。

### KI-3 · dingtalk-plugin 幽灵依赖 dayjs 🟡 · ✅ FIXED

> 2026-09-27：已在 `packages/dingtalk-plugin/package.json` 显式声明 `dayjs`。


- **位置**：`packages/dingtalk-plugin/index.mjs:2,17,27`（`import dayjs`）；`packages/dingtalk-plugin/package.json`（`dependencies: {}`）
- **问题**：运行期使用 `dayjs` 却未在本包 `package.json` 声明，仅靠根依赖 `dayjs@^1.11.10` + `.npmrc` 的 `node-linker=hoisted` 提升才能解析。
- **影响**：严格 / 隔离 linker（非 hoisted）下模块解析断裂。
- **修复方向**：在 `packages/dingtalk-plugin/package.json` 显式声明 `dayjs` 依赖。

### KI-4 · 更新轮询间隔疑似笔误 🟡 · ⚠️ 已消歧，行为未变

> 2026-09-27：`30 * 30 * 1000` 已改写为 `15 * 60 * 1000`——**两者相等（900000ms）,
> 行为完全没变**，只是把「看不出作者意图」的写法改成一眼能读懂的形式。
> 是否应当改为 30 分钟属产品取舍，需要人来定；若确为 30 分钟，把 15 改成 30 即可。


- **位置**：`packages/ui/src/renderer/src/store/index.ts:19`
- **问题**：`setInterval(checkUpdate, 30 * 30 * 1000)` = 900000ms（15 分钟）；`30 * 30` 写法反常，疑似 `30 * 60 * 1000`（30 分钟）之误。
- **影响**：更新检查频率与预期不符（行为偏差，非崩溃）。
- **修复方向**：确认预期间隔后修正表达式；如确为 30 分钟则改 `30 * 60 * 1000`。

### KI-5 · error 日志被误标为 `[warn]` 🟢 · ✅ FIXED

> 2026-09-27：`overrideConsole.ts` 的 error 分支标签改为 `[error]`；
> 原先锁定该缺陷现状的单测已改为断言修复后的行为。


- **位置**：`packages/ui/src/main/utils/overrideConsole.ts:60`
- **问题**：`console.error` 覆写的 `lineHead` 标签写成 `[warn]`（复制自 warn 分支未改），写入 `errorFileStream` 的每行都被标为 warn。
- **影响**：`error.log` 行标签错误，误导排障（日志内容/去向正确，仅标签错）。
- **修复方向**：把该行标签改为 `[error]`。

### KI-6 · 更新检查在 win32/linux 多同后缀资产时静默不更新 🟡 · ✅ FIXED

> 2026-09-27：三个平台统一消歧规则——先按 `_<arch>` 精确匹配，匹配不到则
> **按名字排序取第一个**（任意但稳定）。宁可提示一个可能不是最优的资产，
> 也不要「有新版却静默什么都不做」。


- **位置**：`packages/ui/src/main/features/updater.ts`（`findTargetAsset`，约 :47-51）
- **问题**：`findTargetAsset` 仅对 darwin 按 arch 消歧；win32/linux 若某次 release 存在多个同后缀资产，`targetAsset` 会是 `undefined` → 返回 `null`，导致「明明有新版却不提示更新」。
- **影响**：特定 release 资产布局下自动更新静默失效（不报错、不提示）。
- **修复方向**：为 win32/linux 增加确定性的资产选择（按文件名/arch 精确匹配），或在多候选时给出稳定优先级。

### KI-7 · `waitForPage` 命中后未 break，可能重复 resolve 🟢 · ✅ FIXED

> 已修复：随 `migrate-read-no-reply-reminder`（archive/2026-09-02）的 Puppeteer →
> Playwright 重写一并解决。Playwright 版 `packages/utils/playwright/wait.mjs` 有
> `settled` 守卫且命中即 `return`；缺陷所在的 `utils/puppeteer/wait.mjs` 已删除
> （该文件无其它消费方，与 KI-3 无关）。2026-09-27 的 diff 审查中核实。


- **位置**：`packages/utils/puppeteer/wait.mjs`
- **问题**：遍历页面命中后未 `break`，继续遍历时可能对更低索引页再次 `resolve`（Promise 已 settle，后续为 no-op）。当前实现「取最高索引页」的行为正因此成立。
- **影响**：无实际危害（重复 resolve 为 no-op），属代码整洁性小瑕疵。
- **修复方向**：命中后 `break`，并明确取「最高索引」还是「首个匹配」的语义。

### KI-8 · `formatStaticCombineFilters(undefined)` 抛 SyntaxError 🟢 · ✅ FIXED

> 2026-09-27：入参前置 `?? []` 再深拷贝。此前 `null` 正常而 `undefined` 抛错，
> 这种不对称没有道理，现已统一。


- **位置**：`packages/geek-auto-start-chat-with-boss/combineCalculator.mjs`（`formatStaticCombineFilters`）
- **问题**：实现用 `JSON.parse(JSON.stringify(x))` 深拷贝；传 `undefined` 时 `JSON.stringify(undefined)` 得 `undefined`，`JSON.parse` 抛 `SyntaxError`。传 `null` 则正常返回单个全空条件。
- **影响**：边界输入（`undefined`）会抛异常而非优雅兜底；当前调用方是否会传 `undefined` 需确认。
- **修复方向**：入参前置 `?? []` 或跳过深拷贝的空值分支。

---

### KI-9 · geek-auto 隐式依赖 `@geekgeekrun/sqlite-plugin`（未声明） 🟡 · ✅ FIXED

> 已修复：`packages/geek-auto-start-chat-with-boss/package.json` 现已声明
> `@geekgeekrun/sqlite-plugin`。
>
> **另需注意**：2026-09-27 的 diff 审查发现该包的幽灵依赖远不止这一项——
> `puppeteer`、`puppeteer-extra`、`puppeteer-extra-plugin-stealth`、
> `puppeteer-extra-plugin-anonymize-ua`、`@geekgeekrun/puppeteer-extra-plugin-laodeng`、
> `json5` 六项同样只靠根依赖 + `node-linker=hoisted` 才解析得到。
> 这六项已在同日的整洁度提交中一并补齐声明。


- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs`（import `@geekgeekrun/sqlite-plugin/dist/...`）与其 `package.json`（`dependencies` 未列 sqlite-plugin，仅 `@geekgeekrun/utils`）。
- **问题**：该包 import 了 `@geekgeekrun/sqlite-plugin`，却未在 `package.json` 声明；现状靠宿主 app（`ui` / `run-core`，它们声明了 sqlite-plugin）的 node_modules 提供，属幽灵依赖。独立/新宿主下 import geek-auto 的 `index.mjs` 会 `Cannot find package '@geekgeekrun/sqlite-plugin'`。
- **影响**：任何不经宿主 app 直接复用 geek-auto/index.mjs 的场景（如 Playwright 试点最初把登录流程放进会 import 它的 index.mjs）会解析失败；试点已通过把 Playwright 登录流程解耦到 `login-playwright.mjs`（只依赖 `runtime-file-utils.mjs`）规避。
- **修复方向**：在 `geek-auto-start-chat-with-boss/package.json` 补 `@geekgeekrun/sqlite-plugin: workspace:*` 声明（全量迁移时一并处理）。

### KI-10 · find-chrome-bin 的版本正则认不出 Chrome for Testing（POSIX） 🟢

- **位置**：`node_modules/find-chrome-bin/src/chrome/index.js` 的 `isSuitableVersion`（正则 `/(Google Chrome|Chromium) ([0-9]{3}).*/`），经 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts` 的 `findAndLocateUserInstalledChromiumExecutableSync` 使用。
- **问题**：macOS/Linux 下该函数执行 `chrome --version` 解析文本，而 Chrome for Testing 输出 `Google Chrome for Testing 149.0.7827.55` —— "Google Chrome" 后面不是三位数字，正则不匹配 → 判定「找不到合适版本」。Windows 不受影响：win32 分支读文件 VersionInfo，拼出的是 `Google Chrome 149.x`，"for Testing" 已被抹掉。
- **影响**：**很小**。应用自管的 Chrome for Testing 走 `@puppeteer/browsers` 的 `computeExecutablePath()` 直取路径，不经此正则；只有用户手动把 `CHROMIUM_EXECUTABLE_PATH` / `PUPPETEER_EXECUTABLE_PATH` 指向 CfT 构建时才会在 macOS/Linux 上被误判为「未找到可用浏览器」。
- **是否修复**：**暂不修**。该工具的职责是查找用户经官方渠道安装的 Chrome，CfT 不属于此列（用户不会手动安装它）。为它放宽正则等于扩大该工具的职责范围。
- **相关**：`e2e/browser-assistant.spec.ts` 曾用 CfT 驱动该检测器，在 Windows 上靠 VersionInfo 巧合通过、在 macOS 上暴露失败；已改为用 `resolveDetectableChromePath()` 取本机官方安装的 Chrome（`migrate-launch-boss-site`）。

---

## 低优先级备查（边角项）

- **死代码 `getExecutableFileVersion`**：`packages/utils/windows-only/file.mjs:3-25`（`wmic ... get Version`），全仓无引用者；`windows-only/` 目录唯一文件。可考虑删除。
- **微型 helper `legacy-path`**：`packages/utils/legacy-path.mjs` 的 `get__dirname` 被 CLI 与核心包 import（在用，非死代码），仅未写入现状文档，列此备查。


---

## 2026-09-27 台账回填新增条目

> 这五条来自对 10 个归档变更 tasks.md 的逐条核实（详见各变更的「回填说明」）。
> 它们的共同点：**归档时被当作做完了，实际没有**。

### KI-11 · 落库失败处置策略从未定过 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/sqlite-plugin/src/daemon-client.ts`
- **问题**：`sqlite-plugin-via-daemon-endpoints` 的 design 明写客户端「内含 3s 超时 +
  一次重试，失败时打印并返回 `null`，**不抛异常**」。实现是反的：**没有超时、没有重试、
  失败即 throw**。`retire-legacy-jsonl-protocol` 的 3.2 也把「明确落库失败处置策略」
  列为「必须定，不能默认」，同样没做。
- **影响**：守护进程短暂不可达时，异常沿 hook 链向上冒泡进入任务主流程。
  究竟是中断本轮、还是被哪一层吞掉，没有人分析过，也没有测试覆盖
  （该变更的验收 4.5「制造守护进程不可达」也未做）。
- **已修复（2026-11-22）**：选择「**丢弃并记录**」——
  - 每次尝试独立 3s 超时（`AbortController`），失败后等 100ms 重试一次；
  - 两次都失败（锁文件缺失 / 网络错误 / 超时 / 非 2xx）后只 `console.warn` 一条带
    方法、路径与原因的日志，**返回 null 而不抛异常**；
  - 不静默、不无限阻塞、不引入 worker 侧持久化缓冲；理由写在
    `daemon-client.ts` 文件头的「落库失败处置策略」注释里。
- **验证**：`daemon-client.test.ts` 覆盖「守护进程未启动 → 告警并返回 null」、
  「非 2xx 重试一次后返回 null」、「第一次失败、重试成功不丢弃」、「请求带 3s 超时信号」；
  定向 vitest 26 例通过；`pnpm --filter @geekgeekrun/sqlite-plugin build` 通过。
- **仍开放的相关项**：KI-14（写入端点无 workerId 归属校验）与 KI-15（依赖下载仍用退出码 80），
  二者与本条的失败策略无关。

### KI-12 · MCP 不是真会话，硬杀时任务成孤儿 🟠 · ✅ FIXED（2026-10-25）

- **位置**：`packages/mcp-server/src/daemon-client.ts`（无 WS 连接）、`index.ts:125`（客户端自清理）
- **问题**：规范 `mcp-integration`「Agent 会话的归属与回收」写的是
  「MCP 服务进程 SHALL **作为一个会话接入**守护进程」。实际它**从不连 `/events`**，
  owner 是客户端自己编的字符串 `session:mcp-<pid>`；回收靠进程退出时的自清理
  （SIGINT/SIGTERM/beforeExit 列任务再逐个停）。
- **影响**：MCP 被 `SIGKILL` 或崩溃时清理不执行；而守护进程侧从未存在过这个会话，
  也就不会触发 `onSessionGone` 回收 → 任务成为孤儿。
- **修复方向**：让 MCP 接入 WS `/events`，用服务端下发的 sessionId 作 owner
  （该握手已于 2026-09-27 的 `wire-session-ownership` 建好，接上即可）。
- **已落地（2026-10-25）**：
  - `packages/mcp-server/src/session.ts` 连 `/events`，收到 `session-established` 后才
    返回；owner 用服务端下发的 `session:<id>`（不再自己编）。
  - 事件通道建不起来时**降级**为客户端自清理，并在 stderr 明说「SIGKILL 时无法回收」，
    不假装成功。
  - `entrypoint.e2e.test.ts` 用真实子进程验证：`start_task` 后 `SIGKILL` MCP，
    守护进程在 5 秒内回收该任务；同时断言 owner 确实是 `session:<uuid>`。
  - 同时修掉入口层三个阻断问题：ESM 下 `__dirname`、锁文件读成 `os.tmpdir()`、
    拉起路径少算一层（详见 `mcp-server/README.md` 与提交记录）。

### KI-13 · 熔断的「征询用户」整条链路未接通 🟠 · ⛔ 机制已移除（2026-10-24）

> **本条不再适用，但不是被修好了——是整个机制被删了。**
> 用户拍板：重试退避只保留在「浏览器进程启动」这一层。守护进程侧的 `RestartPolicy`
> （60s→30min 退避 + 熔断 + 应答等待）已随之删除，worker 退出后固定 2 秒重启。
> 于是「征询没接通」这个问题连同它所属的机制一起消失。（浏览器启动那一层另有自己的
> 征询弹窗，见 KI-29——它属于浏览器层，与这套守护进程侧的熔断无关。）
> **代价**：可重启的退出现在每 2 秒重来一次，没有任何东西会叫停；浏览器起不来这一类
> 交给 worker 内的启动退避（3 次 / 15 秒后弹窗征询），其余原因没有等价保护。
> 保留这条记录是为了让后来者知道：这里曾经有一道熔断，是被**主动移除**的，不是从没做过。
> `pause-and-confirm-on-restart-loop` 的落地口径因此改为**浏览器启动级别**（2026-10-24 拍板）。

- **位置**：`packages/daemon/src/runtime/restart-policy.ts:209` 的 `onUserReply`
- **问题**：变更名是 `pause-and-confirm-on-restart-loop`，但 **confirm 那一半没接**：
  `onUserReply()` 全仓只被单测调用；`USER_REFUSED_CONTINUE` 这个退出原因从未被任何
  生产代码产生；渲染层搜 `circuit-breaker` **零命中**，没有任何提示 UI。
- **影响**：实际行为是「熔断 → 等 waitMs → **静默自动重启**」。用户看不到提示，
  也无从选择「停止」。规范承诺的「提示必须包含触发原因与连续失败次数」无从谈起。
- **修复方向**：接一条 daemon→renderer 的熔断提示与应答回传（转发桥已存在），
  或者——如果决定不做征询——把变更名与规范一并改成「熔断后退避重启」，不要留着半截。

### KI-14 · 写入端点无 workerId 归属校验 🟡

- **位置**：`packages/daemon/src/data/records.controller.ts`
- **问题**：`sqlite-plugin-via-daemon-endpoints` 的 1.2 要求「每个 endpoint 接收
  `{ workerId, taskId?, data }`，检查 workerId 是否在 daemon 的 workers Map 里」。
  实际请求体里**根本没有 workerId**，端点不校验调用方身份。
- **影响**：当前靠「回环绑定 + 令牌」兜底，本机任何拿到令牌的进程都能写库。
  风险可控，但这是一个**被设计要求、被悄悄放弃、且没有记录该决定**的安全边界。
- **修复方向**：要么实现校验，要么在规范里明确「不做，理由是 X」。

### KI-15 · 依赖下载仍用数字退出码 80 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts`、
  `packages/ui/src/main/window/browserDownloadProgressWindow.ts`。
- **问题**：`DOWNLOAD_ERROR = 80`。`retire-legacy-jsonl-protocol` 的 2.2 要求把它
  改为退出原因上报（P5 已建好出口），未做。
- **影响**：数字退出码这条已被判死的通道在此处存活至今，与全局「退出原因取代退出码」
  的结论不一致。
- **已修复（`migrate-download-dependencies-to-ipc`）**：
  - 子进程 ↔ 父窗口从 fd 3 JSONL 改为 Electron IPC（`process.send` / `child.on('message')`）；
  - 协议新增 `DEPENDENCY_DOWNLOAD_FAILED`（不可重启），失败消息带 `reason`；
  - 成功 `app.exit(0)`，失败 `app.exit(1)`，删除 `DOWNLOAD_ERROR_EXIT_CODE`；
  - 父窗口优先采用子进程回传的 reason，未收到消息时回退为
    `DEPENDENCY_DOWNLOAD_FAILED`，不误判成功；
  - 保留 500ms 进度节流与 10 秒停滞看门狗。
- **验证**：`protocol.test.ts` 覆盖失败消息、失败原因解析、成功判据与看门狗；
  `pnpm --filter geekgeekrun-ui typecheck:node` 的改动文件无新增错误；
  依赖下载路径已无 `fd: 3` / `stdio[3]` / `DOWNLOAD_ERROR_EXIT_CODE` 残留。
  E2E 失败提示用例已补（`assistant-flows.spec.ts`）。

---

## 规范工件自身的问题

### KI-16 · 10 份主 spec 的 Purpose 仍是 TBD 占位 🟡

- **位置**：`openspec/specs/{auto-chat-core,browser-automation,configuration,data-persistence,
  desktop-app,dingtalk-notification,llm-integration,process-management,read-no-reply-reminder,
  session-login}/spec.md` 的 `## Purpose`
- **问题**：全都是 `TBD - created by archiving change baseline-project-state. Update Purpose after archive.`
  ——`baseline-project-state` 归档时自动生成的占位句，此后没人回来写。
- **影响**：`openspec validate --specs --strict` 因此 10/18 不过。不影响任何行为，
  但它让「spec 全绿」这条信号失效：真出结构性错误时（如 2026-09-27 修掉的 delta 泄漏）
  淹没在同样的红里，看不出来。
- **修复方向**：逐份补写 Purpose（写「这个能力是干什么的、它守的是哪条线」，
  参考已写好的 `daemon-service` / `runner-runtime` / `unit-testing` 三份）。
  纯文档工作，可单独成一个 change。

---

## 运行期缺陷

### KI-17 · 开发模式下派生助手窗口得到空壳 Electron 🟠 · ✅ FIXED

- **位置**：`packages/daemon/src/ui/ui-requests.service.ts` 的 `getElectronEntryArgs()`
  （P5 的 `b8ebe12` 引入）
- **现象**：`pnpm dev` 下跑自动开聊，走到「登录状态检查」、cookie 失效需要拉登录助手时，
  弹出来的是 **Electron 自带的欢迎页**（「To run a local app, execute the following…」），
  而不是 cookie 助手。
- **根因**：该函数读环境变量 `GEEKGEEKRUN_APP_PATH`，读不到就 `return []`。
  函数注释写着「launch-daemon.ts 在 spawn daemon 时已经把 getAppPath() 写进了
  GEEKGEEKRUN_APP_PATH」——**实际上全仓没有任何写入方**，`git log -S` 确认它从未被写过。
  于是开发模式下派生 UI 子进程时少了入口路径，Electron 以「没有 app」启动。
- **为什么藏这么久**：打包模式下 argv[0] 本就是可执行文件、不需要入口路径，
  所以这条回落在打包产物上**恰好正确**——E2E 全绿，问题只在开发态出现。
  又一例「两侧各自都有测试、中间那根线没人测」。
- **修复**：约定改为**显式**，常量与解析放进协议包
  （`packages/protocol/spawn-contract.mjs`，两侧同取一份）：
  界面进程**总是**写 `GEEKGEEKRUN_UI_ENTRY_ARGS`，打包模式写 `"[]"`；
  守护进程读不到就**抛错拒绝派生**，而不是静默回落。
  「打包模式的空」与「没人设置」从此分得开。
- **新增测试**：协议包 7 例；daemon 侧 3 例（开发模式入口路径在 `--mode` 之前、
  打包模式不传、缺失时拒绝派生且不 spawn）；UI 侧 3 例（`launchDaemon` 确实写了那个变量）。
  最后这 3 例正是此前缺的那根线——去掉修复后它们会红。
- **规范侧的缺口**：`daemon-service`「界面请求端点」只说了派生与挂起，
  没说「入口契约必须显式、缺失要拒绝」。可按需补一条 scenario。

### KI-18 · 助手窗口的 IPC 全部注册失败（`ipcMain.off` 少传 listener） 🔴 · ✅ FIXED

- **位置**：`packages/ui/src/main/features/cookieAssistant/ipc.ts:45-47`、
  `packages/ui/src/main/features/browserAssistant/ipc.ts:38`（P5 的 `d5f0fdb` 引入）
- **现象**：BOSS 登录助手窗口能正常显示，但点「点击此处」启动浏览器**毫无反应**。
- **根因**：那四处写的是 `ipcMain.off(channel)`，**不传 listener**。
  `ipcMain.off` 继承自 EventEmitter，第二个参数必填，少传会抛
  `ERR_INVALID_ARG_TYPE: The "listener" argument must be of type function`。
  它恰好位于 `loadURL()` **之后**执行——于是窗口照常显示、三个 handler 一个都没挂上。
  异常落在 `app.whenReady().then(...)` 里成为未处理的 rejection，界面上什么都看不到。
- **两道本该拦住它的闸门都没拦住**：
  1. **TypeScript 报了**（`TS2554: Expected 2 arguments, but got 1`，四条），
     但它们落在类型棘轮的 121 基线里——基线是「不许涨」，不是「已经看过」。
  2. **单测里的假 ipcMain 比真货宽松**：替身的 `off` 对少传 listener 照单全收。
     替身比真货宽松，等于测试在替被测代码打掩护。
- **修复**：改为「只清掉本模块上一次的注册」——模块级保存上次的 `unregister()` 并调用它。
  **不能**改成 `removeAllListeners(channel)`：`cookie-saved` 上还有
  `login-with-cookie-assistant.ts` 的一次性 Promise 监听，整频道清掉会误伤它
  （已就此补一条用例）。
- **同时做的两件事**：把假 ipcMain 的 `off` 改成与 Node 一样严格；
  给此前**零覆盖**的 cookieAssistant / browserAssistant 注册补 8 条用例。
  退回旧写法时这些用例会红，且报的正是生产环境那条 `ERR_INVALID_ARG_TYPE`。
- **棘轮基线**：121 → **117**。

### KI-19 · 独立助手进程没注册公共 IPC 🔴 · ✅ FIXED

- **位置**：`initPublicIpc()` 此前只在 `flow/OPEN_SETTING_WINDOW/index.ts` 里调用
- **现象**：cookie 助手里填好 Cookie 点「确定」，**毫无反应**——不保存、不提示、不关窗。
- **根因**：独立模式（`--mode=cookieAssistant`）的进程里没有设置窗流程，
  于是公共 IPC 一个都没注册。渲染层的
  `invoke('write-storage-file')` 直接 reject（No handler registered），
  `handleSubmit` 里那句 `await` 一抛就没了下文。
- **波及面**不止 cookie 助手：浏览器助手还要
  `check-executable-file` / `choose-file` / `get-os-platform` /
  `open-external-link` / `send-feed-back-to-github-issue`；
  LLM 配置助手还要 `fetch-config-file-content` / `update-window-size`。
- **修复**：新增 `features/standalone-bootstrap.ts`，把独立模式的进程级准备
  （注册公共 IPC + `window-all-closed` 退出）收在一处，并**跟着 `UI_ASSISTANT_MODES` 走**
  ——将来新增助手模式不必记得再抄一遍。`initPublicIpc()` 同时加了进程内幂等保护
  （它现在有两个调用方，`ipcMain.handle` 二次注册会抛）。
- **另外**：`handleSubmit` 补了 catch。保存失败必须说出来——
  原来连 reject 都被 await 吞掉，用户看到的只是「点了没反应」。

### KI-20 · 独立助手保存后不关窗 🟠 · ✅ FIXED

- **位置**：`cookieAssistant/ipc.ts` 与 `browserAssistant/ipc.ts` 的 saved 监听
- **问题**：随主窗口打开时，关窗由调用方（`login-with-cookie-assistant.ts` /
  `config-with-browser-assistant.ts`）的一次性监听负责；**独立进程里没有那个调用方**，
  于是保存后窗口停在原地。而退出码是在窗口 `closed` 里才给的——
  进程因此不退出，发起界面请求的任务**永远挂着等**。
- **修复**：独立模式下由 saved 监听自己关窗；非独立模式保持原样（已补用例分别守住两条路径）。

### KI-21 · 已有任务在跑时点「开始」没有任何反馈 🔴 · ✅ FIXED

- **位置**：`flow/OPEN_SETTING_WINDOW/ipc/index.ts` 的
  `run-geek-auto-start-chat-with-boss` / `run-read-no-reply-auto-reminder`
- **现象**：点「保存配置，并开始求职！」后遮罩弹出、写着「正在运行中」，
  但步骤永远停在第一步「启动子进程 👉」。
- **根因**：`runCommon()` 发现同名任务已在运行时**什么也不启动**就返回
  `{ isAlreadyRunning: true }`，而这两个 IPC handler 只 `return { runRecordId }`——
  **把它丢了**。渲染层无从得知，照旧弹遮罩。
- **实证**：`~/.geekgeekrun/log/log.log` 第 35904 行，
  `2026-10-02 10:21:00.914 [log][PID=1252] "任务已在运行中"`——
  正是用户点击的那一刻，走的就是这条分支。
- **修复**：`isAlreadyRunning` 一路带到渲染层并明确提示
  「已有一个求职任务在运行，本次未重新启动……如需重来，请先『结束任务』」。
  同时把**启动失败**也改为可见（原先只 console.error + 埋点，遮罩仍停在「正在运行中」，
  于是任何一种失败都长同一个样）。判定逻辑抽到
  `renderer/src/utils/launch-feedback.ts`，两个页面共用。

### KI-22 · 任务运行态快照整条链路是死的 🟠 · ✅ FIXED

- **位置**：`daemon/src/tasks/task-manager.service.ts`
- **问题**：`WorkerInfo.runtimeStorage.stepStatusMapByStepId` 在 `startTask` 里
  初始化成 `{}` 之后**从没被写过**，而且**不在 `listTasks()` / `getTask()` 的投影里**。
  消费方却有两个，都在渲染层：
  - `GeekAutoStartChatWithBoss` 的 `onMounted` 靠它取回 `runRecordId` 来决定是否
    重新显示运行遮罩 → 永远取不到 → **切换页面回来后对话框就没了**，而任务还在跑；
  - `RunningOverlay.applyRuntimeStepStatus()` 靠它恢复步骤 → 永远早退 →
    **步骤退回全是待办**。
- **为什么没被发现**：广播是一次性的，界面在线时一切正常；只有「重新挂载」
  这条路径会暴露，而它没有测试。
- **修复**：`relayGuiMessage()`（worker→GUI 消息的唯一咽喉）在转发前把
  `prerequisite-step-by-step-check` 记进快照；两处投影补上该字段；
  渲染层对快照里没有的步骤回落为「待办」（原来 `return step` 连图标都不画，
  因为这条分支从不执行，所以一直没人看见）。

### KI-23 · 休眠后 worker 卡死却不退出 🟠 · OPEN

- **位置**：`geek-auto-start-chat-with-boss` 主脚本 / `daemon` 的任务存活判定
- **现象**：电脑休眠后浏览器自动化停止、浏览器窗口未关闭，worker 进程**仍然活着**，
  于是长期占住 `geekAutoStartWithBossMain` 这个任务名，后续所有启动都被判为
  「已在运行」（KI-21 让这件事连提示都没有）。
- **实证**：`~/.geekgeekrun/log/error.log`，PID 1397 从 02:16 持续到 04:50
  反复抛 `TimeoutError: Timed out after waiting 120000ms` 与
  `TargetCloseError: Page closed!`，**全部是未处理的 promise 拒绝**，进程始终没退。
- **现有机制为何不起作用**：规范 `daemon-lifecycle`「任务自身的失联自愈」说的是
  **worker 失去守护进程连接时自行退出**。休眠不影响本机连接，worker 没失联，
  只是干不动活了。守护进程这一侧**没有任何任务存活性判定**——
  只要进程还在，它就一直算「running」。
- **已采用方案 2（daemon 侧任务心跳）**，2026-10-02 落地：
  - 任务进程周期上报心跳（`GEEKGEEKRUND_WORKER_ID` 自选，不枚举 mode）；
  - 守护进程超过阈值没收到就判定失能，写下 `TASK_UNRESPONSIVE` 退出报告后回收，
    并广播 `task-unresponsive`；
  - 该原因**可重启**——失能多半是暂时故障，倾向恢复；反复失能由熔断状态机兜住。
    > **更正（2026-10-22）**：首版实现里「回收后会重启」是**假的**。`reclaimUnresponsiveTask`
    > 照抄 `stopTask` 提前摘除了登记，而 exit 处理器靠「`workers.get(id)` 是否仍是自己」
    > 判定当前实例、进而决定重启——于是这次退出被当成旧实例的退出，**不重启**；
    > 可广播里的 `restarting` 只看原因与退出码，照样写 `true`。界面被告知会重启，实际没有。
    > 已修（见 KI-27），并补了用真实子进程走完「回收 → 重启」的集成测试。
- **其中最费思量的一条：怎么把「机器睡了」和「任务死了」分开。**
  机器休眠时守护进程自己也被冻结，它的定时器不走、任务的心跳也发不出来；
  醒来后若直接按时间差判定，**所有**任务都会被判失能，而它们可能个个都好好的。
  判据是定时器漂移：任务死了是**它一个**的时间差变大，机器睡了是**所有人**连同
  守护进程的定时器一起跳。检测到挂起时本轮不判定、重置全部基线，
  真死的任务至多晚一个窗口被发现。
  时间常量放在协议包（`task-liveness.mjs`）——它们分属两个进程却必须一起成立，
  两边各写一份迟早漂成「间隔比阈值还长」，那等于每个任务都会被判失能。
- **未采用**方案 1（给 Puppeteer 操作设总超时）：更治本，但要动 ~3600 行的自动开聊
  主脚本（coverage 排除项、最难测的一块）。心跳是外科式的，先把「卡住了没人管」
  这件事堵上；日志里那串 `TimeoutError` 本身仍值得单独治，留作后续。

### KI-24 · 开了薪资筛选又没填城市，一个岗位都投不出去 🔴 · ✅ FIXED

- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs` 的
  `updateJobListData()`（已提取为 `job-prefilter.mjs`）
- **问题**：列表页「按城市预屏蔽」的触发条件是三选一（城市 / 工作经验 / 薪资
  任一项处于「只跳过、不标记」），而循环体**只按城市**屏蔽，且没有再检查城市清单
  是不是空的：

  ```js
  if ((城市…&&城市清单非空) || (工作经验…) || (薪资筛选已开 && 策略为 NO_OP)) {
    for (const it of jobListData) {
      if (!expectCityList.includes(it.cityName)) blockJobNotSuit.add(it.encryptJobId)
    }
  }
  ```

  当触发它的是**薪资或工作经验**那两条、而用户**没填城市**时，
  `![].includes(任何城市)` 恒为真——**列表里每一个岗位都被屏蔽**，
  最后报「当前筛选条件下找不到岗位」。
- **默认模板下就能撞上**：`boss.json` 模板的 `expectCityList` 是 `[]`，
  `expectSalaryNotMatchStrategy` 缺省即 `NO_OP`。
  **新用户只要设一个薪资下限、不填城市，就一个岗位都投不出去**，
  而现象与「这个筛选条件下确实没有岗位」一模一样，没有任何线索指向这里。
- **修复**：按城市屏蔽的前提，必须是用户真的填了城市清单。
  逻辑提取为 `job-prefilter.mjs` 的纯函数并补 12 例单测
  （含「只设薪资没填城市 → 一个都不屏蔽」这条回归断言，退回原实现时会红）。

### 关于薪资区间匹配本身（核实结论：**正确**）

同一轮核实了薪资区间判断。用户给的六条用例**全部符合预期**，
语义是「区间有交集即匹配、端点闭合、空的一侧表示不设限」。

一处差点被误判为缺陷的地方值得记下来：边界取值用的是
`parseFloat(x) || null`，看起来该用 `?? null` 才对。**不能改**——
`parseFloat(null)` 得到 NaN，而 `??` 只认 null/undefined，NaN 会原样流下去；
`任何数 <= NaN` 恒为 false，于是「有一侧留空」会被悄悄翻译成
「所有岗位都不匹配」，再按 `expectSalaryNotMatchStrategy` 处置——
若那是「在 BOSS 上标记不合适」，等于把每个看过的岗位都在站上标成不合适。

为防住这次「修正」，`hasIntersection` 现在遇到 NaN **直接抛错**，
不再静默返回 false；判断逻辑也提取为 `salary-filter.mjs` 并补 37 例单测。

### KI-25 · 拿不到活跃时间的职位被当成「活跃度合格」放行 🟠 · ✅ FIXED

- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs` 的活跃度判定
  （已提取为 `boss-activeness.mjs`）
- **问题**：原实现只处理了**空字符串**一种缺失形态：

  ```js
  if (activeTimeDescForCompare === '') activeTimeDescForCompare = '半年前活跃'
  const indexOfActiveText = activeDescList.indexOf(activeTimeDescForCompare)
  if (range > 0 && indexOfActiveText > 0 && indexOfActiveText <= range) { 判为不活跃 }
  ```

  页面没给活跃时间时 `activeTimeDesc` 也可能是 `null` / `undefined`，
  它们走不进那个 `=== ''` 分支，`indexOf(null)` 得到 **-1**，
  `-1 > 0` 为假——**整个判定被跳过**，职位当作活跃度合格放行。
- **同一个洞还盖着另一种情况**：BOSS 改了活跃时间的文案（出现枚举里没有的说法）时，
  `indexOf` 同样返回 -1，同样被当成活跃。
- **两种形态在真实数据里都存在**：用户本地库 `boss_active_status_record.lastActiveStatus`
  为 NULL 的 88 条、为空串的 404 条。
- **修复**：凡是解析不出活跃度的，**一律按最不活跃处理**——拿不到信息时倾向于不投递，
  投错了要占用户一次沟通机会、还可能惊动对方，少投一个的代价小得多。
  并区分两种缺失：「页面没给」不告警（常见现象，刷屏会淹没真信号），
  「给了但枚举不认识」**告警**——那意味着 `activeDescList` 该更新了，
  不吭声的话所有职位都会被判为不活跃。
- 判定提取为 `boss-activeness.mjs` 的纯函数，29 例单测；
  退回「只认空字符串」的写法时其中 7 例转红（已验证）。

### KI-26 · 登录浏览器子进程的回调对着已销毁的窗口发消息 🟠 · ✅ FIXED

- **位置**：`packages/ui/src/main/features/cookieAssistant/ipc.ts` 的登录子进程
  `exit` / `data` 回调
- **现象**：主进程抛 `TypeError: Object has been destroyed`，栈指向 `ChildProcess` 的
  `exit` 回调（即 `win.webContents.send('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')`）。
- **根因**：回调持有的是 `win` 的引用，而它的触发时刻不由窗口决定——用户保存或取消 →
  窗口关闭 → `closed` 里 `killSubprocess()` → 子进程退出 → 回调触发，此时窗口早已销毁。
  对已销毁的窗口取 `webContents` 即抛；在主进程里是一个未捕获异常，会弹出 Electron 的
  错误对话框。采集到 Cookie 的 `data` 回调同理。
- **KI-20 让它更容易撞上**：独立模式下保存后现在会自行关窗，于是「保存 → 关窗 → 杀浏览器」
  这条路径变成了主路径。
- **顺带修了同一处回调的第二个问题**：重新点「启动浏览器」会先杀旧进程再起新进程，而旧进程
  的 `exit` 是**异步**到达的。原实现无条件把「当前子进程」置空，新起的那个就被抹掉了——
  之后既关不掉、也杀不了；并且还会错误地告诉渲染层「登录页已关闭」。
- **修复**：往渲染层发消息统一走 `safeSendToWindow`（先问 `isDestroyed()`，它在销毁后仍可
  安全调用）；`exit` 回调只在「当前持有的就是它」时才收尾。
- **测试**：6 例，含两个对照组（窗口仍在时照常转发）与「渲染层主动 kill 后仍照常通知」
  （保持原行为）。已验证修复前其中 3 例转红。
- **已排查**：`webContents.send` 的其余调用点都经 `mainWindow?.`，而 `mainWindow` 在
  `closed` 时置空，不受影响。

### KI-27 · 从任务管理器结束 worker，被记成「正常退出」且不重启 🔴 · ✅ FIXED

- **位置**：`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`、
  `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts` 的 `process.on('SIGTERM', …)`（现已移除）
- **现象**：用户从系统任务管理器结束自动开聊 worker 进程，界面显示「程序已正常退出」，
  且任务不会重启。用户认为这是异常退出、应当重启。
- **根因**：两个 worker 的 SIGTERM 处理函数都是 `process.exit(0)`。守护进程把
  **未上报的退出码 0** 记作 `NORMAL`、不重启。
- **实测结论比「处理函数写错了」更深一层**：对一个**空的** Electron 进程 `kill -TERM`，
  即使**没有任何处理函数**，也以 **exit code=0 signal=null** 退出（Chromium 的优雅关闭）。
  对照：`SIGKILL` 得到 `code=null signal=SIGKILL`。所以光删掉处理函数**不解决问题**——
  从退出码上看，「被杀死」与「正常跑完」**完全一样**，能把两者分开的只有退出码本身。
- **修复（经过一次改道）**：首版是在两个 worker 里注册 SIGTERM 处理函数、以 143 退出，
  随后扩成 SIGTERM / SIGINT / SIGHUP 三个。用户指出「代码里不必判断信号」——说得对：
  认信号的做法漏一个信号就漏一个口子。改为**不认信号**：入口 `main/index.ts` 里，
  若本进程是守护进程派生的任务（有 `GEEKGEEKRUND_WORKER_ID`），就挂
  `app.on('before-quit', () => app.exit(1))`（`utils/unexpected-quit-guard.ts`）。
  依据是实测：信号触发的优雅关闭都会经过 `before-quit`，而任务**自己**决定结束
  （`process.exit(n)`、`exitWithReason`）不经过它——所以走到 `before-quit` 的一定是
  「有人让 Electron 去退出」，信号、关机、注销都算，无需知道是哪一种。
  对照实验（Electron）：`process.on('exit')` / `will-quit` 里改 `process.exitCode`
  **无效**（仍是 0）；`before-quit` 里 `app.exit(1)` 对 SIGTERM / SIGINT / SIGHUP 都得 1，
  而显式 `process.exit(0)` 仍是 0。守卫装在入口而不是 worker 流程里，因为
  `verify:worker-clean` 不许 worker 流程 import electron。
  > **更正（用户指出）：守卫首版没有上报退出原因，违反规范。** `daemon-service`「退出原因上报
  > 与合成」要求任务在自行退出前 MUST 先上报、收到确认再退出、确认超时则直接退出。首版守卫
  > 直接 `app.exit(1)`——退出原因只能靠守护进程合成。现改为：`before-quit` 里
  > `preventDefault`（实测能把信号触发的退出推迟到异步工作完成）→ 上报
  > `TERMINATED_EXTERNALLY`（新增，任务**自己上报**的原因，可重启）→ 无论上报成败都
  > `app.exit(1)`。**重复触发也必须 `preventDefault`**，否则放行的那次会让 Electron 在
  > `app.exit(1)` 之前以 0 退出。
  > 为此受理端点改为**首次上报为准**：守护进程自己写下的结论（如失能回收的
  > `TASK_UNRESPONSIVE`）不能被任务随后一句「我被终止了」覆盖——后者是前者的后果，不是原因。
  > 已知边角：上报进行中又连发信号，进程会被后到的信号直接杀死（退出码 null，仍是异常），
  > 此时上报可能没发完，守护进程合成「未上报崩溃」，同样可重启，规范允许。
  > **产品口径（用户拍板）**：退出码为 0 才算正常；只要不是 0——包括没有退出码——一律异常。
  > 普通 Node 进程被信号杀死时退出码本来就是 null，天然符合；只有 Electron 的优雅关闭
  > 把它抹成了 0，守卫补的正是这一处。
- **不影响用户主动停止**：守护进程下发停止时，**在发 SIGTERM 之前**就把 taskId 记入
  「用户停止」，退出原因由它决定，与退出码无关。集成测试专门钉了这一条：
  同一个非 0 退出码，外部杀死 ⇒ 重启，用户停止 ⇒ 不重启。
- **测试**：用真实子进程走完整条链路（`task-exit-restart.integration.test.ts`）——
  外部终止且非 0、SIGKILL、退出码 0、用户停止、失能回收，共 5 例。其中「退出码 0 ⇒ 正常、
  不重启」那条是**反面对照**，钉住守护进程这一侧的契约，免得有人把守卫去掉。
  首版测试在 SIGTERM 抢在处理函数注册之前到达时测到的是默认处置（退出码 null），
  补了「傀儡就绪后再发信号」。
- **口径与界面**：界面遮罩的「正常 / 异常」判定抽成纯函数 `renderer/src/utils/worker-exit.ts`：
  守护进程有结论时以结论为准（`NORMAL`、**`USER_STOPPED`** 算正常，其余都是异常），
  没有结论才退回看退出码——`code === 0` 才正常，非 0、`null`、没带都是异常。
  把 `USER_STOPPED` 算作正常是**我引入的显示回归的修补**：被用户停止的 worker 现在以
  非 0 退出，若只按退出码看，会显示成「程序异常退出」，与「用户点的停止」自相矛盾。
- **相关但未处理（另记）**：外部杀死 worker 后，它派生的 Chrome **仍会留在桌面上**，
  重启后又会再开一个。`daemon-lifecycle`「进程组级清理保证」的三条规则只覆盖
  「守护进程消亡 / 任务被停止 / owner 消亡」，**没有覆盖「任务自己没了」**；
  守护进程的 exit 处理器只在用户停止时才清理残留。（每次启动用的是全新的临时
  user-data-dir，所以不会因 profile 锁导致重启失败，只是多出一个孤儿浏览器。）
  需要先决定「任务非用户停止地退出后，是否一律清理其残留浏览器」，再动。
- **相关但未处理（另记）**：界面的运行遮罩收到 `worker-exited` 时**不看 `restarting`**，
  所以外部杀死后会显示「程序异常退出」+「关闭」按钮，而 2 秒后守护进程已经把它重启了。

### KI-28 · 无界面的进程在 macOS 的 Dock 里冒图标 🟡 · ✅ FIXED

- **现象**：macOS 上，守护进程、自动开聊 / 已读不回 worker、登录页与手动逛的外壳进程启动后，
  Dock 里各冒出一个 Electron 图标。
- **根因**：只有两个「用户入口」模式和依赖下载流程各自调了一次 `app.dock?.hide()`，零散、
  靠记性——新增一个无界面的 mode 就再冒一个。
- **产品规则（用户拍板）**：无界面的进程不应出现在 Dock 里；一旦它创建了窗口或对话框才展示图标。
- **修复**：`utils/dock-visibility.ts` + 入口里**最先**引入的副作用模块 `hide-dock-if-headless.ts`：
  1. 判据取自 protocol 包的界面模式清单（与守护进程校验界面请求是同一份）——没有 `--mode`
     （设置主窗口）和 `UI_ASSISTANT_MODES` 有界面，**其余一律无界面**；新增无界面 mode 自动被藏起来。
  2. 无界面 ⇒ 启动即 `app.dock.hide()`。
  3. **兜底**：无界面进程一旦 `browser-window-created` 就 `dock.show()`，最后一个窗口关闭后再 `hide()`。
     目前所有无界面流程都不自己建窗（需要界面时请守护进程另起独立的界面进程，自带图标），
     所以这条是为将来 / 判错准备的。
  4. 非 macOS 什么都不做。
- **顺带删掉的遗留**：`cookie-invalid-handle-plugin` 里 worker 在等登录助手时自己 `dock.show()` /
  `hide()`——那是助手还在 worker 进程内建窗时代的做法。现在助手是独立进程、自带图标，
  worker 没有窗口，不该也冒一个。入口与依赖下载流程里零散的 `dock?.hide()` 也一并收口。
- **实测**（macOS，用 `lsappinfo` 每 15ms 取一次 ApplicationType）：
  不处理 ⇒ 一直 Foreground；`dock.hide()` 放最顶部 ⇒ 约 65–95ms 后变 UIElement；
  放 `ready` 之后 ⇒ 约 130ms；`setActivationPolicy('accessory')` 与放最顶部相当。
  `hide → 建窗时 show → 关窗后 hide` 整套走通。真实构建产物上 `--mode=launchDaemon`：
  `Foreground@101ms → UIElement@230ms`，之后一直隐藏。
- **没能消除的一下闪烁**：进程在 JS 跑起来之前就已向系统登记为前台应用，约 130ms 的图标是
  JS 层面藏不掉的。要彻底没有，得在 Info.plist 设 `LSUIElement`，但那对整个应用生效，
  界面进程就得反过来自己 `dock.show()`——是打包层面的改动，且我无法在这里完整验证打包后的
  菜单栏与激活行为，所以没做。
- **测试**：29 例，含判据表、启动即隐藏、建窗显示 / 关窗再藏 / 还有别的窗口时不藏、非 macOS、
  以及一条守着「该模块必须排在入口里第一个有实质依赖的 import 之前」的顺序测试
  （越晚藏闪得越久）。已验证去掉启动时的隐藏、或把 import 挪到重模块之后，测试都会红。

### KI-29 · 浏览器启动失败时 worker 固定 5 秒无限重试 🔴 · ✅ FIXED

- **现象**：把浏览器可执行文件配成一个「存在、可执行、但不是浏览器」的文件（实测配成 TextEdit），
  worker 每 5 秒起一次、秒失败、再等 5 秒，**永不停止**；界面仍是「正在运行中」。
- **实证（2026-10-24）**：`error.log` 里 `Failed to launch the browser process!` 每 5.01 秒一条，
  从 11:15 刷到 11:25 之后仍在继续；同段时间 `$TMPDIR/ggr-chat-<taskId>-*` 从 1384 涨到 1498 个
  （848MB）——**每尝试一次泄漏一个 profile 目录**（`mainLoop` 里 `mkdtemp`，成功失败都不删）。
- **为什么没人拦住**：这轮循环里进程一直活着、心跳也正常，任何**进程级**的看护都够不着；
  而 worker 的 catch 只认 `Could not find Chrome` / `no executable was found` 两条，
  `Failed to launch the browser process` 落进「普通错误 → 睡 5 秒重来」。
- **修复**：退避**只加在浏览器启动这一层**（用户拍板：全仓唯一的一处重试退避）：
  - 新增 `packages/utils/browser-launch-backoff.mjs`：5s → 10s → 20s → 40s → 60s（封顶），
    **3 次尝试（首次 + 2 次重试）/ 2 次等待 / 合计 15 秒**；成功启动一次即复位
    （退避衡量的是**连续**失败）。
  - 两个 worker（开聊 / 已读不回）的启动都换成 `launchWithBackoff`；启动失败时删掉这次新建的临时
    profile 目录，泄漏就此止住。
  - **作用域仅限首轮初始化**：「浏览器初始化测试页面访问」通过后不再退避、不再征询，按外层固定 5 秒重试。
  - **一次尝试 = 启动 + 测试页**：整体 **15 秒总超时**（超时关闭浏览器，含超时后才启动完成的进程）；
    测试页每次启动写入临时目录、`file://` 打开、用完即删，不再随包携带资源文件。
  - **耗尽后征询用户**（2026-10-24 追加）：弹一个独立 UI 进程里的消息框
    「浏览器进程在 xx 秒内重启了 xx 次，您的浏览器配置可能存在问题；是否继续运行？」，
    两个按钮「是的，继续运行（倒计时，默认）/ 中止执行」。
    倒计时时长就是**下一次退避的等待**（默认 60s），到点自动选「继续」。
    - 继续 → 计数清零、重新来一轮；
    - 中止 → 以 `USER_REFUSED_CONTINUE`（不可重启）终态退出；
    - 弹窗问不到（守护进程不可用）→ 以 `BROWSER_LAUNCH_FAILED` 终态退出，不冒充用户同意。
  - `GEEKGEEKRUND_BROWSER_LAUNCH_RETRY_BASE_MS` 可把基准压到 500ms（验收测试 1.5 秒跑完）；
    因子与封顶不开放覆盖——测试要验的正是递增与封顶的形状。
- **测试**：`browser-launch-backoff.test.mjs` 17 例（递增 / 封顶 / 复位 / 耗尽 / 继续 / 中止 /
  问不到 / env 覆盖 / 初始化完成后不再退避）、`browser-init-test.test.mjs` 13 例（HTML 常量、临时文件生成与删除、
  标记严格比对与 `file://` 导航、15 秒总超时、超时后迟到句柄也会被关闭）、`ui-request-client.test.ts` 5 例（文案与退出码映射）、
  `MessageBox/index.test.ts` 3 例（倒计时自动选默认项、手动点中止撤销计时）、
  步骤清单改为 5 步；协议测试里的「不可重启清单」同步改为七条。
- **进程级一侧**：`RestartPolicy`（60s→30min 退避 + 熔断）已按用户要求整体删除，
  worker 退出后固定 2 秒重启；详见 KI-13 的说明。

### KI-30 · MCP 入口层三处 bug：启动即崩或永远连不上 daemon 🔴 · ✅ FIXED（2026-10-25）

- **位置**：`packages/mcp-server/src/index.ts`、`packages/mcp-server/src/daemon-client.ts`
- **现象**：`node packages/mcp-server/dist/index.js` 直接
  `fatal: ReferenceError: __dirname is not defined` 退出 1；即使绕过，也读
  `os.tmpdir()/geekgeekrun-daemon.lock`（daemon 实际写
  `$GEEKGEEKRUN_HOME/run/daemon.lock`），所有工具报 `daemon not reachable`；
  自动拉起又把 dist 的上一层当成仓库根（实际只到 `packages/`），找不到
  `packages/daemon/dist/index.js`。
- **为什么之前 40 条测试全绿**：测试都注入 `lockFilePath`、在进程内直接调
  client / handler，从不 spawn 入口；`mcp-server` 也不在覆盖率 include 里。
  这是本项目反复出现的「两边都有测试、中间那根线没人测」的又一例。
- **修复**：
  - 用 `fileURLToPath(import.meta.url)` 取代 `__dirname`，向上三层定位仓库根；
    `fs.existsSync` 取代 ESM 里不存在的 `require.resolve`。
  - 锁文件改走 `@geekgeekrun/utils/runtime-dir.mjs` 的 `getRuntimeFolderPath()`；
    `normalizeRuntimeDirEnv()` 让 spawn 出的 daemon 继承同一目录。
  - 新增 `entrypoint.e2e.test.ts`（真子进程 stdio + 临时 HOME + 真 daemon）
    与 `entrypoint-autolaunch.e2e.test.ts`（无 daemon 时自动拉起），
    并断言锁文件落在运行时目录、工具真能调用。
  - `mcp-server/src/**/*.ts` 加入覆盖率 include，避免同类问题再次隐身。

### KI-31 · MCP `start_task` 是任意命令逃生舱 🟠 · ✅ FIXED（2026-10-25）

- **位置**：`packages/mcp-server/src/tools/index.ts` 的 `startTaskSchema`
- **问题**：工具 schema 直接收 `command` + `args`，daemon 的 `POST /api/tasks`
  也不校验白名单——Agent（或任何拿到令牌的客户端）可以以用户身份执行任意命令。
  这与规范 `mcp-integration`「接口只暴露既有能力，不提供逃生舱」直接冲突；
  契约测试自己就用 `node -e 'setInterval(...)'` 起任务，等于把洞当成正常路径。
- **修复**：
  - MCP 工具只接受 `workerId` + `persistent`，不再暴露 `command` / `args`。
  - 新增 `POST /api/tasks/known`：daemon 用与界面链路相同的约定拼
    `[...UI_ENTRY_ARGS, --mode=<workerId>]`；未知 worker 返回 400。
  - `packages/protocol/worker-modes.mjs` 维护唯一白名单
    （`geekAutoStartWithBossMain` / `readNoReplyAutoReminderMain`）。
  - 契约测试改为走真实的 `/api/tasks/known → spawn` 路径，并断言
    `launchBossSite` 这类内部辅助进程被 400 拒绝。

### KI-32 · daemon CLI 没有启动逻辑 🟠 · ✅ FIXED（2026-10-25）

- **位置**：`packages/daemon/src/index.ts`
- **问题**：`dist/index.js` 只有导出，没有「被直接执行时启动」的入口；
  `pnpm start` 跑完构建后执行它，**立即以 0 退出**。MCP 自动拉起也因此
  看到 `daemon exited immediately`。
- **修复**：入口按 `process.argv[1]` 判断是否被直接执行，是则调
  `startSingletonDaemonService()`；`pnpm start` 加 `--keep-alive`，
  手工起的 daemon 不会因空转 40 秒后退出。`entrypoint-autolaunch.e2e.test.ts`
  覆盖了这条路径。

### KI-33 · 筛选方式与 AI Prompt 从未被保存 🔴 · ✅ FIXED（2026-10-27）

- **位置**：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts` 的 `save-config-file-from-ui`
- **问题**：该处理器对 `boss.json` 逐字段 `hasOwn` 白名单写入，**没有** `jobFilterMatchType`
  与 `jobFilterLlmPrompt`。界面上选「AI匹配」、填 Prompt、点保存都显示成功，
  但落盘的文件里没有这两个字段；重开页面回到「字符串/正则匹配」、Prompt 为空，
  运行时读到的也是默认 `regex`。自 `f4a3f02` / `7a16b5e` 引入 AI 筛选起即如此。
- **为什么没被发现**：回显链路（读 `boss.json`）有测试，而写链路只测了别的字段；
  渲染层单测不经过这个主进程处理器。
- **发现方式**：给选项卡标题加 radio 指示时，补的 E2E 断言「保存后 `boss.json` 里是 `ai`」，读到 `undefined`。
- **修复**：处理器补写两个字段（`jobFilterMatchType` 收敛到 `ai`/`regex`，Prompt 去首尾空白）；
  `e2e/auto-chat-config.spec.ts` 的「筛选方式标签带 radio」用例覆盖保存 → 写盘 → 回显。

### KI-34 · daemon CORS 漏放 DELETE/PUT 🟡 · ✅ FIXED（2026-10-27）

- **位置**：`packages/daemon/src/index.ts` 的 `app.enableCors({ methods })`
- **现象**：`pnpm dev` 下点「删除历史」/「取消收藏」，控制台报
  `Method DELETE is not allowed by Access-Control-Allow-Methods in preflight response`，
  记录删不掉。
- **范围**：只影响 **dev 模式**。打包产物的页面是 `file://` 来源，实测（对修复前的 daemon
  从渲染层发 DELETE）直接放行、返回 404 而非 CORS 错误，所以 E2E 与生产环境都看不到它。
  渲染层经 client-sdk 直连的 PUT/DELETE 目前只有这一个调用点；配置 PUT、调度 PUT/DELETE
  走主进程 / MCP，不经浏览器 preflight。
- **修复**：`methods` 放行 `GET,POST,PUT,PATCH,DELETE,OPTIONS`；`service.test.ts` 加 preflight
  用例，并**扫描全部 `*.controller.ts` 用到的动词**逐个断言被放行——以后新增路由动词忘了放行会红。
  已在修复前的代码上确认这 3 条会红。
- **注意**：修复要重新构建 daemon（`pnpm --filter @geekgeekrun/daemon build`），并让旧 daemon
  退出——单例锁会让新进程复用仍在跑的旧 daemon。

### KI-35 · AI 筛选的薪资口径比确定性筛选更严 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/geek-auto-start-chat-with-boss/llm-job-filter.mjs` 的
  `buildListFilterMessages` / `buildDetailFilterMessages`。
- **现象**：配置「月薪 40K以上」、职位标注「20-40K」，AI 判「薪资范围 20-40K 未达到
  月薪 40K以上」→ 不通过。而确定性筛选（`salary-filter.mjs`）是**区间相交、端点闭合**，
  20-40K 与 [40, +∞) 在 40K 相交，属于符合。两套口径分叉时，AI 模式比正则模式更严。
- **根因**：两个阶段的 system 只把用户 Prompt 原样转给模型，没有写薪资区间语义；
  模型按字面把「上限 40K」读成「没到 40K」。
- **附带问题**：验证缓存 key 只含用户 Prompt。只改 system 口径、Prompt 不变时，
  旧判定会一直被命中（页面上表现为「AI 评估结果来自缓存」的旧结论）。
- **修复**：两阶段 system 共用 `SALARY_MATCH_RULE_TEXT`（区间相交、端点闭合、
  「40K以上 vs 20-40K」示例、年包折算、不跨计薪方式比较、解析不出区间不判不符）；
  缓存 key 带入 `LLM_FILTER_PROMPT_VERSION`（本次置 2），旧口径结果自然失效。
- **验证**：`llm-job-filter.test.mjs` 断言两个 system 都带该口径；实际模型判定需在
  mock 页重新跑一次 AI 验证（或取消勾选「使用缓存结果」）确认。

### KI-36 · 预览页弹窗被吸顶搜索条压住 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/mock-boss-site/src/components/JobDetail.vue` 的「已向BOSS发送消息」与
  「选择原因」两个全屏弹窗；`PageJobsMain.vue` 的吸顶搜索条。
- **现象**：弹窗遮罩盖不住搜索/筛选条，`backdrop-filter` 的模糊也对其不生效；弹窗打开时点击
  搜索条区域命中的是搜索条而不是弹窗。
- **根因**：两个弹窗渲染在职位详情里，而详情容器是 `position: sticky; overflow-y: auto`。
  sticky 会创建独立的 stacking context，弹窗的 `z-index: 1000` 只在该上下文内生效，整体仍被
  吸顶条的 `z-index: 50` 压在下面。
- **修复**：把两个弹窗（连同原因加载与提交逻辑）按原类名与文案移到列表页根节点，详情里的
  「不合适」入口改为向父级发事件；契约测试的 DOM 选择器保持不变。
- **验证**：弹窗打开时在搜索条位置执行 `elementFromPoint` 命中 `.greet-boss-dialog`；
  `mock-boss-site smoke` 通过。

### KI-37 · 开发态预览回退到随包职位数据 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/mock-boss-site/server/job-source.mjs`、`production-server.mjs`、
  `mock-api-plugin.mjs`。
- **现象**：职位库里有大量职位，预览页却显示「已经到底了 · 共 62 个职位」。
- **根因**：开发态 mock server 用 `sqlite3` CLI 读 `public.db`，Windows 上通常没有该命令，
  读取失败后静默回退到随包的 62 条；正式包虽然优先取 daemon 快照，但服务先开始监听、预览页
  可能在首次快照返回前加载，也会停在 62 条。
- **修复**：两态统一按 daemon 快照 → `sqlite3` CLI → 随包 JSON 的顺序取数；开发态首个
  `/wapi`、`/mock` 请求等待一次快照，正式服务在开始监听前先取一次，之后每 5 秒刷新。
- **验证**：假 daemon 实测开发态与正式服务均为 `source=daemon`；预览 E2E 与 mock 自动开聊 E2E 通过。

### KI-38 · 向导活跃度初值与配置页不一致 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`PromptWizardPanel.vue` 的活跃度步骤与 `PromptAuthoringPanel.vue` 的打开参数。
- **现象**：配置页默认「本月活跃」（7），向导却从「不筛选」开始，不拖动就会生成不含活跃度条件的 Prompt。
- **修复**：`openWizard` 增加 `initialActiveRange`，经窗口参数传给面板初始化拉杆。
- **验证**：单测初值用例；E2E 进入活跃度即显示「本月活跃」。

### KI-39 · 正则模式详情仍展示 AI 判定 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`PageJobsMain.vue` 传给 `job-detail` 的 `ai-verification`。
- **现象**：切回字符串/正则模式后，详情仍展示缓存里的 AI 见解、原因与匹配度。
- **修复**：仅 AI 模式传入 AI 状态，其余模式传 `null`。
- **验证**：走查与 E2E 覆盖的 AI/正则模式切换。

### KI-40 · 不合适原因的职位项类型错误 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`PageJobsMain.vue` 的 `reasonLabel`（由 `JobDetail.vue` 迁入）。
- **现象**：原因列表显示「“前端开发工程师 - 国际支付（北京）”职位」，引用的是职位名称。
- **修复**：改取 `jobInfo.positionName`，取不到时回退职位名称。
- **验证**：打开「不合适」弹窗实测为「“前端开发工程师”职位」。

### KI-41 · 首屏 `previewFor(null)` 渲染报错 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`PageJobsMain.vue` 的 `previewFor(job)`。
- **现象**：首屏 `currentJob` 为 `null` 时读取 `job.encryptJobId` 抛错，Vue 渲染中断，
  `stickyBar` 的 ref 在 `mounted` 后的 `nextTick` 里仍不可用，吸顶高度变量没被写入。
- **修复**：`previewFor` 对空值返回 `null`；吸顶观察改为 `nextTick` 后初始化并做空值保护。
- **验证**：首屏控制台无渲染报错；详情吸顶偏移量实测正确。

### KI-42 · 模态框 Esc 收紧后 E2E 与开关规范脱节 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`e2e/auto-chat-config.spec.ts` 的 `closeAssetDrawer()` 与向导的模态框用例；
  `FilterAssetDrawer.vue`。
- **现象**：抽屉已声明 `:close-on-press-escape="false"`，但 `closeAssetDrawer()` 仍按 Esc
  并断言抽屉隐藏——历史/收藏相关的 9 条用例都会在隐藏断言上超时。同时，唯一一条
  「点击遮罩 / 按 Esc 不关闭」的 E2E 开在 Prompt 向导的 `el-dialog` 上，向导改成独立
  Electron 窗口后该用例被删除，替代用例一直没补，规范里承诺的 E2E 兜底落空。
- **根因**：两次并发会话各自改动——模态框会话收紧 Esc 并只补了静态扫描；向导会话删掉
  依赖旧形态的 E2E 时没有迁到其它对话框；随后归档的 `add-modal-close-guard` 写入了
  「E2E 至少覆盖一个对话框」，但没人补回。
- **修复**：`closeAssetDrawer()` 改为点击抽屉标题栏关闭按钮，并补「按 Esc 仍可见」断言；
  新增用例「模态框：点击遮罩或按 Esc 都不会关闭，点取消才关闭」，以职位类型选择对话框
  （仍是 `el-dialog`、不依赖模型/网络）为代表链路。
- **验证**：定向 E2E 4 条通过（模态框 1 条、抽屉相关 3 条）；静态扫描 2 passed；
  `openspec validate --all --strict` 27/27。

### KI-43 · AI 评估预检低估缓存命中 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`packages/mock-boss-site/server/ai-filter-verification.mjs` 的 `preflight()`。
- **现象**：同 5 个职位、同 Prompt 连跑两次。第一次 `ai-eval-done` 为
  `cached 0 / requested 10`（5 列表 + 5 详情）；第二次实际 `cached 10 / requested 0`，
  但预检返回 `cachedCount 0 / listBatches 0 / detailCalls 5`，确认框显示
  「缓存命中 0；预计新增：列表 0 批、详情 5 次」。
- **根因**：预检只查列表阶段缓存；列表命中且决策为 `match` 的职位直接
  `detailCalls += 1`，没有再用详情 key 查一次缓存。
- **修复**：对列表命中的 match 职位构造详情 entry 调 `cacheClient.getMany`，详情命中计入
  `cachedCount`（按职位数），未命中才计入 `detailCalls`；列表命中且非 match 的职位直接计入
  缓存命中；列表未命中只计入列表批次，不猜详情调用。
- **验证**：`ai-filter-verification.test.mjs` 新增 6 例（列表+详情都命中、列表命中 match
  详情未命中、列表命中 mismatch、列表未命中、缓存读取失败、不勾选缓存）；15 例全部通过。

### KI-44 · 模拟运行每 1–2 分钟超时并重启浏览器 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs` 逐个职位流程里的
  `page.waitForResponse` / `waitForFunction`（默认 30s）；重点怀疑 1457（点职位卡后等
  `/wapi/zpgeek/job/detail.json`）、1959（点「立即沟通」后等
  `/wapi/zpgeek/friend/add.json`），以及 1996 附近招呼弹窗的关闭。
- **现象**：模拟运行期间 worker 日志每 1–2 分钟出现
  `[Run core main] An internal error is caught, and browser will be restarted in 5000ms.`；
  `error.log` 对应 `TimeoutError: Timed out after waiting 30000ms`（2026-11-22
  12:04:25 / 12:05:18 / 12:06:47 / 12:08:31 / 12:09:24 / 12:10:15）。用户看到的是
  运行面板「中断/重来」，不是进程崩溃。
- **已排除**：worker 进程未重启（同一 PID 持续）；mock 页 `__vue__`/分页在打包产物上
  正常（单独验证可滚到 7 页 70 条）；缓存本身工作正常（列表 5/10 命中，详情 5/5 命中）。
- **怀疑根因**：
  1. 多处 `await click(); await page.waitForResponse(...)` 是**先点后挂监听**，mock
     服务响应快（120ms 级），监听可能错过响应 → 30s 超时。来源列表切换、详情、开聊、
     标记四处都是这个顺序。
  2. 开聊成功后的招呼弹窗用 `page.$` 一次性检查 `.greet-boss-dialog .cancel-btn`；
     若弹窗尚未渲染或选择器未命中，弹窗留着，下一次点职位卡被遮罩吃掉 → 详情等不到响应。
- **建议修复**：把 `waitForResponse` 的 promise 建在 click 之前（5 处），给每一处失败加
  可区分的错误/trace 标签；开聊后用 `waitForSelector` 等弹窗再关闭，并在每个职位开始时
  兜底关闭残留弹窗。
- **修复**（2026-11-22）：
  1. 5 处 `waitForResponse` 全部改为「先建 promise、再点击」——标记原因、标记保存、
     来源切换、详情、加好友（含两处二次确认分支）；
  2. 详情等待按响应 URL 里的 `jobId`/`encryptJobId` 过滤，避免提前命中上一个职位
     仍在途的响应（URL 不带 id 时退回宽松匹配，兼容真实 BOSS）；
  3. 开聊后用 `waitForSelector` 等招呼弹窗渲染再关闭；每次点职位卡/开聊前先兜底关闭
     残留弹窗；跳去聊天页再 `goBack` 的路径不再白等；
  4. 每处等待挂 `wait-timeout` 探针（仅 `GGR_VERIFY_TRACE=1`），失败时能指出具体位置。
- **验证（2026-11-22 12:31–12:45，真实 BOSS AI 模式）**：25 次详情判定（23 match /
  2 mismatch）、23 次开聊、2 次 BOSS 标记、25 条 `ai_match_record`；`error.log` 为空，
  `TimeoutError` 0 条、`[Run core main]` 0 条、`wait-timeout` 0 条，
  `chat-dialog-close` 23/23 都找到了弹窗。期间 worker PID 变化一次（12:41 前后，
  像是手动停止后重开；日志里没有崩溃/重启记录）。
- **复跑与最终验证（2026-11-22 13:36–14:06，模拟运行 30 分钟）**：详情点击
  `detail-click` 69 次、`detail-response` 69 次，逐条 jobId 全部匹配；31 次详情
  （29 match / 2 mismatch）、29 次开聊、7 个列表页（前 4 页列表缓存 10/10 命中，
  后 3 页为新职位、按预期未命中）；`wait-timeout` 0、`TimeoutError` 0、
  `[Run core main]` 0；业务表 chats/marks/ai_match 保持不变，缓存表新增 92 行。
  其中 13:48–14:03 有约 15 分钟没有 worker 事件，但 daemon 每 5 秒的日志持续、
  `isSageTimeEnabled=true`，属于 SageTime 的人为停顿，不是卡死。
- **未覆盖**：真实跑是 AI 模式、职位全是计薪类型 1；8.4 的日薪/时薪类型门槛仍需
  用正则模式实跑验证。

### KI-45 · AI 筛选把区间相交的工作经验判成不符合 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/geek-auto-start-chat-with-boss/llm-job-filter.mjs` 的两阶段 system。
- **现象**：真实求职运行中，用户要求「2-10 年」，阿里淘天 AI 前端开发职位标注「1-3 年」，
  AI 解读为「职位经验要求为 1-3 年，低于用户要求的 2-10 年」，被标为不合适；但 1-3 与 2-10
  在 2-3 年区间相交，应判符合。
- **根因**：system 只写了薪资的区间相交口径（KI-35），没有工作经验的口径。模型按字面把
  「职位上限 3 年」读成「低于期望下限 2 年」，AI 模式比用户意图更严。
- **修复**：新增 `EXPERIENCE_MATCH_RULE_TEXT`，列表 / 详情两阶段 system 共用：区间相交、
  端点闭合、`2-10 年 vs 1-3 年 → 符合` 示例、「经验不限/在校/应届」视为不设限制、
  解析不出年数区间不据此淘汰。`LLM_FILTER_PROMPT_VERSION` 2 → 3。
- **验证**：`llm-job-filter.test.mjs` 35 例通过（含新口径断言）。

### KI-46 · AI 筛选只凭职位类型/名称匹配就开聊 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/geek-auto-start-chat-with-boss/llm-job-filter.mjs` 的详情阶段 system。
- **现象**：光汇石油集团的职位名称与 BOSS 职位类型都是「前端开发工程师」，但职位描述的
  实际工作内容是游戏客户端，与 Web 前端无关；AI 解读为「职位类型完全匹配前端开发工程师，
  描述也提及前端」，仍被开聊。
- **根因**：详情 system 把职位名称、职位类型、职位描述并列作为依据，没有规定冲突时以谁为准。
  招聘者选错 BOSS 职位类型时，类型/名称会给出错误信号，而描述才是实际职责。
- **修复**：新增 `JOB_DIRECTION_RULE_TEXT`（仅详情阶段）：职位类型/名称只是标签、可能选错，
  以职位描述的实际职责、工作内容与所需技能为准（不限行业：研发看具体技术方向，销售看业务
  方向与客户，行政看职能范围，产品看产品领域）；类型/名称匹配但描述明显属于另一方向时判
  `mismatch`（`jobDetail`）；偶发一次关键词不算匹配；描述信息不足时不据此淘汰。列表阶段
  保持粗筛，不引入该规则。
- **验证**：`llm-job-filter.test.mjs` 断言详情 system 含方向口径与三个字段映射、列表 system
  不含该口径；35 例通过。

### KI-47 · AI 模式字段高亮误用结构化条件 🟠 · ✅ FIXED（2026-11-22）

- **位置**：`packages/mock-boss-site/src/components/PageJobsMain.vue`、
  `packages/mock-boss-site/src/components/JobDetail.vue` 的字段高亮；数据来自
  `packages/mock-boss-site/server/filter-preview.mjs` 的 `computeFieldMatches`。
- **现象**：AI Prompt 期望城市包含「杭州」，职位详情判定为「AI 通过 / AI匹配度 95%」，
  但页面把杭州标成红色；同一张卡片上的结论与字段配色自相矛盾。
- **根因**：AI 模式下 `buildFilterPreview` 仍按 `boss.json` 的 `expectCityList`、
  `expectWorkExpList`、薪资上下限与职位正则计算 `fieldMatches`，页面直接拿这些值上色。
  Prompt 与结构化配置不一致时（Prompt 含杭州、`expectCityList` 不含），城市就被判成不符合。
  `filter-preview.mjs` 的注释已约定 AI 模式只展示公司等确定性高亮，但实现没有兑现。
- **修复**：新增 `aiDecisionFieldMatches(state)`，AI 模式下由 AI 判定驱动字段高亮——
  详情阶段 `match` 标绿（职位描述保持中性）、`mismatch` 只标 `reasonType` 指向的字段红、
  列表阶段 `match` / `unknown` / 无判定全部中性；公司白/黑名单仍保持确定性。列表卡片与详情
  面板共用该函数，正则模式行为不变。
- **验证**：`filter-highlight.test.mjs` 新增 6 组用例（通过 / 各原因不通过 / 列表通过 /
  未知 / 公司覆盖 / 公司字段不被覆盖）；定向 vitest 与 `pnpm verify:modules` 通过。

### KI-48 · MCP 读不到任务结束后的退出原因 🟡 · ✅ FIXED（2026-11-22）

- **位置**：`packages/mcp-server/src/session.ts`、`packages/mcp-server/src/tools/index.ts`；
  对照 `packages/daemon/src/tasks/task-manager.service.ts` 的 exit handler。
- **问题**：`mcp-server-and-skill` 的验收闭环要求「任务结束读退出原因」，但 daemon 只把
  `worker-exited`（含 `reason.code/message/detail`）经 WS 广播一次，随后就从 `workers`
  Map 与 `exitReports` 里删掉；MCP 的 `session.ts` 只消费 `session-established`，没有缓存
  退出事件，`get_task_status` 在任务退出后直接 404。结果是 Agent 只能看到「任务没了」，
  读不到 `USER_STOPPED` / `BROWSER_LAUNCH_FAILED` / `USER_REFUSED_CONTINUE` 等具体原因。
- **影响**：不影响任务启动、回收与运行中轮询；影响的是「结束后归因」这一条交互模式，
  `skills/geekgeekrun/SKILL.md` 里「失败时读 detail」的承诺对 MCP 不成立。
- **已修复（2026-11-22，`harden-mcp-boundary-and-exit-visibility`）**：
  - `session.ts` 握手后继续消费 `worker-exited`，用 `createExitCache` 按 workerId 缓存
    `{ code, message, detail, at, restarting }`；TTL 10 分钟、上限 100 条、同键覆盖。
  - `get_task_status` 在 daemon 404 时回退返回 `status: "exited"` + `lastExit` +
    `source: "session-cache"`；运行中状态优先，不读缓存；无缓存时保持原错误。
  - `start_task` 成功后清除同 workerId 旧记录，避免旧退出原因覆盖新任务。
  - `skills/geekgeekrun/SKILL.md` 与 `packages/mcp-server/README.md` 同步说明缓存生命周期。
- **验证**：`session.test.ts` 覆盖缓存 TTL/上限/覆盖与 WS 事件；`tools-exit-cache.test.ts`
  覆盖 404 回退、运行中优先、无缓存报错、start 清理；`entrypoint.e2e.test.ts` 用 150ms
  短命任务真实验证「退出后能读到 `NORMAL`」；定向测试 48 例通过。

### KI-49 · BOSS 线上开聊成功弹窗不关闭 🟠 · ✅ FIXED（2026-12-13）

- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs` 的开聊成功处理。
- **现象**：点击「立即沟通」后 BOSS 弹出「已向BOSS发送消息」遮罩，自动化流程停在这里；
  手动点右上角关闭或「留在此页」后才继续。
- **根因**：代码只等待 `.greet-boss-dialog .greet-boss-footer .cancel-btn`（mock 站点类名），
  线上 BOSS 实际是 `.zp-start-chat-greet-dialog` + `.zp-start-chat-greet-close` /
  `.zp-start-chat-greet-btn`，选择器一直等不到，弹窗便留在页面上。
- **修复**：新增 `chat-greet-dialog.mjs`，同时兼容 mock 与线上两套类名；开聊成功后等待
  关闭按钮（最长 5s）并点击，残留弹窗在下一轮点击开聊前也会先清理。
- **验证**：`chat-greet-dialog.test.mjs` 断言选择器覆盖线上/ mock 两套类名、优先线上
  按钮并回退 mock；mock 站点弹窗同时带线上类名，`mock-auto-chat.spec.ts` 的「默认配置向
  月薪 K 职位发起开聊」走线上「留在此页」分支并通过。

### KI-50 · 运行浮层无限停在「启动子进程」 🟠 · ✅ FIXED（2026-12-13）

- **位置**：`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`、
  `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`、`features/run-common.ts`。
- **现象**：点击开始后运行浮层第一步「启动子进程」一直转圈；后续步骤全部灰色，
  「结束任务」只能手动收尾。日志里可能只有主窗口启动/守护进程刚拉起，没有 worker 输出。
- **根因**：worker 起来后只做一次 `connectToDaemon()` + `ping`，失败即静默挂住
  （Electron 进程不会因为未处理拒绝自动退出）；同时主进程 `get-status`、
  `createRunRecord`、`start-worker` 的 HTTP 调用没有超时，守护进程不响应时界面也永远等。
- **修复**：新增 `features/daemon-handshake.ts`，worker 等待守护进程握手时按指数退避重试
  （30s 上限，ping 单次 5s），失败则把 `worker-launch` 标成 rejected 并以
  `DAEMON_HANDSHAKE_FAILED` 终态退出（不可重启）；`runCommon` 的启动链路加 10s/30s 超时，
  失败会抛回渲染层、隐藏浮层并提示，不再无限挂起。`connectToDaemon` 重连时关闭旧 socket
  并按连接身份过滤回调，避免旧连接的 close 清掉新连接；worker 上报步骤也带 5s 超时。
- **验证**：`daemon-handshake.test.ts` 覆盖一次成功、重试成功、超时三种路径；
  `run-common.test.ts` 覆盖创建运行记录超时；协议退出原因单测更新；
  mock 开聊 E2E 通过。

### KI-51 · 暗色模式启动/开窗闪亮白屏 🟠 · ✅ FIXED（2026-12-25）

- **位置**：`packages/ui/src/renderer/index.html`、`packages/ui/src/renderer/src/main.ts`、
  `packages/ui/src/renderer/src/hooks/useColorScheme.ts`、`packages/ui/src/main/window/mainWindow.ts`
  以及 `packages/ui/src/main/features/*/window.ts` 等所有 `BrowserWindow` 工厂。
- **现象**：用户已选择暗色模式（手动 `dark`，或 `system` 且系统为暗色）时，Electron
  渲染进程启动/首次展示窗口（含主窗口及各独立助手窗口）会先露出几帧亮白色画面，随后
  才切换为暗色界面。
- **根因**：
  1. 所有 `BrowserWindow` 均未传 `backgroundColor`，Electron 默认使用 `#FFFFFF`。
  2. 主题只在渲染层 `main.ts` 的 `initColorScheme()` 执行后才给 `<html>` 加 `dark`
     并设置 `color-scheme`；首帧绘制可能早于这段模块脚本执行。此时打包后的 CSS 已加载，
     `html, body` 的 `background-color: var(--el-bg-color)` 取的是 Element Plus 默认浅色
     `#ffffff`，`ready-to-show` 等到的正是这一帧白底画面，显示后才切暗，形成白闪。
  3. 主题偏好仅存在渲染层 `localStorage`，主进程创建窗口前读不到，无法提前设置窗口
     背景色或 `nativeTheme.themeSource`。
  4. 主窗口与各独立窗口（`llmConfig`、`resumeEditor`、`browserAssistant`、
     `cookieAssistant`、`readNoReplyReminderLlmMock`、`oobe`、`messageBox`、
     `browserDownloadProgress`、`promptWizard` 等）各自创建 `BrowserWindow`，没有统一的
     主题初始化入口，修复时必须覆盖全部窗口而非只改主窗口。
- **修复（2026-12-25）**：
  1. 新增 `packages/ui/src/renderer/public/theme-init.js` 并在 `index.html` `<head>` 中作为
     阻塞式经典脚本引入（满足 CSP `script-src 'self'`）；在首帧前同步读取 `localStorage`
     与 `matchMedia` 给 `html` 加 `dark` 类并设置 `color-scheme`。
  2. 新增 `main/utils/appearance-theme.ts` 读写 `userData/appearance-theme.json` 主题镜像；
     `useColorScheme` 在初始化与切换时通过 `appearance-theme:set` IPC 同步主进程；
     `initPublicIpc` 注册该通道并同步更新所有现存窗口背景。
  3. 全部 `BrowserWindow` 工厂统一传入 `backgroundColor: getWindowBackgroundColor()`。
- **验证**：devbox 打包产物 `theme-verify` 通过——设置页切暗后镜像写入 `{"scheme":"dark"}`、
  当前窗口背景变为 `#141414`；正常退出重启后首屏 `html.dark === true`、窗口背景 `#141414`；
  `theme-audit-after` 主窗口/独立窗口暗色截图无白屏，浅色模式不回归。原生标题栏同步
  （`nativeTheme.themeSource`）仍留给任务 5.2。
- **关联**：`openspec/changes/add-appearance-theme`（`tasks.md` 5.3）。
