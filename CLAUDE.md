# CLAUDE.md

本文件为 AI 助手（Claude Code 等）在本仓库工作时提供指引。

## 项目概览

**牛人快跑 (geekgeekrun)** —— BOSS直聘自动批量开聊工具，帮助求职者调研市场行情、批量开聊 BOSS。

架构在 2026-08/09 的 infra 重构中换过一次底座（蓝图 P0–P8，见
`docs/geekgeekrund-refactor-blueprint.md`）：**一个 daemon（HTTP + WebSocket）作为唯一底座，
UI / worker / MCP 都只是它的客户端**。原先的 `pm`（JSONL 文件管道 + worker_threads）
与 `run-core-*`（CLI 脚手架）两个包已删除。浏览器自动化已全部迁到 Playwright
（登录、站点注入、已读不回催单、自动开聊核心）；Puppeteer 运行时依赖已移除，
`@puppeteer/browsers` 仅用于浏览器下载与路径计算。

- 语言 / 运行时：Node.js **20.16.0**（Volta 锁定），全量 **ESM**（`type: module`，多为 `.mjs`）
- 包管理器：**pnpm 8.x**（`engines` 限制 `>=8.15.9 <9.0.0`），monorepo 使用 `pnpm-workspace.yaml`
- 关键依赖：Playwright + playwright-extra（stealth / laodeng）、cheerio、dayjs、Electron、TypeORM + better-sqlite3、Vue 3 + Pinia（UI）

## Monorepo 结构（`packages/*`）

| 包 | 作用 |
|----|------|
| `daemon` (`@geekgeekrun/daemon`) | **底座**。NestJS，HTTP + WebSocket（`/events`）。**TypeScript**，需编译到 `dist/`。生命周期（会话/任务/归属、空转退出、单例锁）、数据面、界面请求、配置端点、定时调度 |
| `protocol` (`@geekgeekrun/protocol`) | 跨进程协议的唯一定义：退出原因注册表、事件名常量、DTO 类型、UI 模式枚举 |
| `client-sdk` (`@geekgeekrun/client-sdk`) | daemon 的客户端 SDK，renderer 与其它进程经它查询数据 |
| `mcp-server` (`@geekgeekrun/mcp-server`) | MCP 服务端，把 daemon 能力暴露给 Agent。**TypeScript** |
| `geek-auto-start-chat-with-boss` | 自动开聊核心逻辑、配置/存储文件模板、job 过滤条件 |
| `ui` (`geekgeekrun-ui`) | **Electron 桌面应用**，electron-vite + Vue 3 + Pinia，`src/{main,preload,renderer,common}`。六个 `--mode` 独立模式（五助手 + `messageBox`）由 daemon 按需 spawn |
| `landing-page` (`@geekgeekrun/landing-page`) | **用户协议页**（Vite + Vue 2.7 + Element UI 2 + IE11 legacy 构建），路由 `#/term-of-use`。安装器与首次运行界面共用同一份 `dist/page.html`；`window.checkAgreement()` 是宿主契约 |
| `sqlite-plugin` | 数据持久化，**TypeScript**（需 `tsc` 编译到 `dist/`），基于 TypeORM |
| `launch-bosszhipin-login-page-with-preload-extension` | 带预加载扩展的登录页启动 |
| `laodeng` (`puppeteer-extra-plugin-laodeng`) | 自定义反检测插件；Playwright 侧使用 `playwright.mjs` 适配器 |
| `dingtalk-plugin` | 钉钉通知 |
| `utils` | 共享工具（playwright 辅助、GPT 请求、运行时目录、退出原因上报、Windows 专用） |

> 已删除：`pm`、`run-core-of-geek-auto-start-chat-with-boss`、`boss-auto-browse-and-chat`、
> `run-core-of-boss-auto-browse`。看到引用它们的文档或注释，那是陈述旧状态。

## 常用命令

```bash
# 安装依赖（务必用 pnpm）
pnpm install

# 起守护进程（会先编译 daemon）
pnpm start
# 等价于 pnpm --filter @geekgeekrun/daemon build && node ./packages/daemon/dist/index.js

# TS 包需先编译
pnpm --filter @geekgeekrun/sqlite-plugin build   # 或 dev 监听
pnpm --filter @geekgeekrun/daemon build

# UI（Electron）
pnpm --filter geekgeekrun-ui dev                 # 开发
pnpm --filter geekgeekrun-ui build               # 构建
pnpm --filter geekgeekrun-ui typecheck           # 类型检查（node + web）
pnpm --filter geekgeekrun-ui lint                # eslint --fix
pnpm --filter geekgeekrun-ui format              # prettier
pnpm --filter geekgeekrun-ui build:win           # 打包 Windows 安装包

# 测试（Vitest 单测 + Playwright E2E）
pnpm test                # = test:unit
pnpm test:unit           # Vitest 全量单测（node + happy-dom 两 project）
pnpm test:watch          # 监听模式
pnpm test:coverage       # 覆盖率 + 门槛 gate（可测范围行覆盖率 ≥80%）
pnpm test:e2e            # Playwright E2E（需先 pnpm --filter geekgeekrun-ui build:unpack + 桌面环境）

# 静态校验（CI 按此顺序跑，见 .github/workflows/ci.yml）
pnpm verify                  # = verify:modules + verify:worker-clean
pnpm verify:modules          # 包入口与跨包引用的可解析性冒烟（按 bundler + TS ESM 规则静态解析）
pnpm verify:worker-clean     # 断言 worker 侧不再引入 Electron（P5 的不变式）
pnpm verify:typecheck-ratchet  # 类型错误棘轮：不得超过 scripts/typecheck-baseline.json
                               # 语法错误（TS1xxx）零容忍——它会让总数**变少**，单独计数
                               # 修掉一批后用 --update 下调基线
```

> **完整门槛**（提交前自查，与 CI 同序）：
> `verify:modules` → `verify:worker-clean` → `verify:typecheck-ratchet` → `test:coverage`
> → `pnpm --filter geekgeekrun-ui build`。涉及 UI/打包产物的另加 `build:unpack` + `test:e2e`。

### 测试约定（详见 openspec/specs/unit-testing、e2e-testing）
- **框架**：单测 Vitest 4（根 `vitest.config.ts` 用 `test.projects` 分 node/web 环境），E2E Playwright + Electron。
- **隔离铁律**：测试**不得**触达真实 BOSS 直聘、不出网、不读写用户真实 `~/.geekgeekrun`。单测经 `test.env` + `test/setup/home-isolation.ts` 把 HOME/USERPROFILE 重定向到临时目录（规避 `runtime-file-utils` 模块级副作用）；E2E 经 fixture 注入隔离 HOME。
- **覆盖范围**：覆盖除「BOSS 依赖主脚本」与「Electron 窗口/引导/整窗页面视图」外的全部源码；后两类计入 `coverage.exclude`（逐项注明）并交 E2E。测试文件与源码同目录（`*.test.{ts,mjs}`）。
- **sqlite-plugin 单测**直接测 `src/*.ts`；`tsconfig.json` 已将 `*.test.ts` 与 `test-helpers.ts` 排除出 `tsc` 构建（否则会破坏 `dist/` 扁平布局）。

### 前端模板与 E2E 硬规则（生成代码前必读）

- **Vue 模板里的 UnoCSS 工具类必须写在 `class` 里，禁止裸属性**。例如：
  - 错误：`<div color-#999>`、`<el-select w100%>`
  - 正确：`<div class="color-#999">`、`<el-select class="w100%">`
  `#`/`%` 不是合法 HTML 属性名，Vue 会在 Electron 渲染时 `setAttribute` 抛
  `InvalidCharacterError`，表现为整页白屏；编译、类型检查、单元测试都不一定抓得到。
  已有静态扫描：`packages/ui/src/main/utils/vue-template-attributes.test.ts`。
- **所有模态框禁止点击遮罩或按 Esc 关闭**：`<el-dialog>` / `<el-drawer>` 必须显式写
  `:close-on-click-modal="false"` 与 `:close-on-press-escape="false"`；
  `ElMessageBox.confirm` 等必须在选项里写 `closeOnClickModal: false` 与
  `closeOnPressEscape: false`。用户常在框内填写或确认内容，误点遮罩或顺手按 Esc 会
  静默关闭并丢掉已填数据；关闭只走明确的「取消 / 关闭」按钮或代码里的 `v-model`。
  除非有明确需求，不得放开这两项。
  静态扫描：`packages/ui/src/main/utils/modal-overlay-close.test.ts`。
- **任何 UI 交互改动都必须补 E2E**，至少覆盖：页面能渲染、相关 tab/按钮可见、点击后对话框能打开、
  关键回填/保存链路。只跑 `typecheck` 或组件单测不算完成。
- **E2E 只跑改动相关用例，不跑全量**。补完用例后用 `-g "<用例名>"` 精确匹配，不要跑整个
  spec 文件，更不要跑 `pnpm test:e2e` 全量——单 worker 跑完一个 spec 要十几分钟，
  而改动通常只涉及一两条用例。全量只在用户明确要求回归时跑。
- 配置页 E2E 命令（先打包，再只跑目标用例）：
  ```bash
  pnpm --filter geekgeekrun-ui build:unpack
  env -u ELECTRON_RUN_AS_NODE pnpm exec playwright test auto-chat-config.spec.ts --workers=1 -g "<用例名>"
  ```
  `ELECTRON_RUN_AS_NODE=1` 会让打包后的 GeekGeekRun 退化成 Node，拒绝 `--remote-debugging-port`。
- **样式/视觉改动要留改动前后截图**：动手前先截一张基线，改完在相同窗口尺寸、相同滚动位置
  再截一张，汇报时并排给出两张图的路径与差异说明（位置、间距、颜色）。截图放
  `test-results/`（已 gitignore）或系统临时目录，**不要提交进仓库**；E2E 里可用
  `page.screenshot({ path })` 留档，临时改样式比对时也可用截图后还原的方式，但不要把
  临时改动留在工作区。
- **在 Vite root（`packages/ui`）之外新增跨包文件后，dev server 可能看不到**：表现为
  `Failed to resolve import ... Does the file exist?`，但文件确实存在。`electron.vite.config.ts`
  已给 main/preload/renderer 设 `server.fs.cachedChecks: false`；如果旧进程仍在跑，重启
  `pnpm dev` 一次即可（Vite 5 默认缓存目录快照，不会自动发现软链包里的新文件）。
- **LLM 配置字段有两套命名**：`llm.json` 用 `providerCompleteApiUrl/providerApiSecret`，
  低层调用可能用 `baseURL/apiKey`。统一走 `packages/utils/gpt-request.mjs` 的 `completes()`，
  不要在调用方各自猜字段；改这里要跑 `gpt-request.test.mjs`。
- 新增 Prompt/正则工具时，注意职责归属：生成 Prompt 的工具放 AI 匹配，Prompt→正则/手动输入放字符串/正则；
  改布局同步更新 `e2e/auto-chat-config.spec.ts` 的归属断言。
- 新增 `el-form-item` / 嵌套 `el-form` 前先考虑是否会触发 Element Plus 的
  `updateLabelWidth` 循环；不要在隐藏 dialog 里塞参与主表单布局的表单项。若必须加，先跑
  `auto-chat-config.spec.ts` 验证页面仍能渲染。
- **不要把 Vue `reactive`/`ref` 的 Proxy 直接传给 `window.api.*` IPC**。Electron 的结构化克隆
  会报 `An object could not be cloned.`，表现为点击后无反应/白屏但普通 console 未必有错误。
  统一先用 `toIpcPlain()`（`JSON.parse(JSON.stringify(value))`）转普通对象；新增 IPC 调用必须
  在 E2E 里真实点击一次对应按钮。
- **Prompt→正则必须返回完整字段集合并显式重置缺失项**。字段与默认值集中在
  `filter-rule-generator.mjs` 的 `RULE_FIELD_DEFAULTS`：期望公司、屏蔽公司正则、工作地、薪资上下限/
  计算方式、工作经验、职位三正则、详情匹配逻辑、活跃度。模型漏掉的字段不能保留旧表单值，
  必须用默认值覆盖；新增/修改字段要同步生成器、`FILTER_RULE_FIELD_KEYS`、预览标签和 E2E。
- **Prompt→正则的取值必须收敛到配置页真实可选的范围**：工作经验只能是下拉里能选的 7 项
  （不含「不限」与被禁用的「在校生」）、城市只能是城市选择器里的名字（「杭州市」→「杭州」）、
  薪资单位随计算方式变（月薪 K、年包万元，别把年包按 K 写）。这些清单在 `filter-rule-generator.mjs`
  的 `WORK_EXP_OPTIONS` / `BOSS_CITY_NAMES`，与配置页同源——配置页的选项变了要同步校验，
  不要在生成器里另抄一份。系统提示词里的示例是回归样本（`RULE_GENERATION_EXAMPLES`）：
  测试会让它们零错误通过校验，改示例或字段时一起改。描述/名称正则运行时是「命中才通过」，
  排除必须写负向先行断言，别单独写 `外包|驻场`。
  排除词要识别否定说法（描述里的「非外包 / 不是外包 / 不接受外包」不能算外包）：用
  `exclude-keyword-regexp.mjs` 的 `buildExcludeKeywordsLookahead` 构造，不要手写朴素的
  `(?!.*(外包|驻场))`；生成器会用 `upgradeExcludeLookaheads` 自动升级模型写的朴素版本。
  它是启发式（否定词须在关键词前 4 字内、同一分句），改它要跑 `exclude-keyword-regexp.test.mjs`。
- **职位类型正则只能由 BOSS 官方职位类型枚举生成**。快照在
  `packages/geek-auto-start-chat-with-boss/boss-position-types.json`（只保留
  `code`/`name`/`subLevelModelList`），用 `pnpm run sync:boss-position-types` 手工同步；
  测试与运行时不得联网。Prompt→正则的 `expectJobTypeRegExpStr` 必须收敛到枚举：一级/二级名称
  展开为它下面每一层的子类型，非枚举名称忽略并写进预览错误；正则用 `^(?:...)$` 精确匹配并把
  名称按长度倒序，避免 `Java` 命中 `JavaScript`。UI 选择器在 `JobTypePickerDialog.vue`，主配置页
  与「通用职位条件配置」页各有一个入口；枚举数据是深冻结的，传给 `el-tree` 前必须 clone
  （树会往节点数据里挂 `$treeNodeId`，否则渲染报 `object is not extensible`）。
- 活跃度必须用项目表达：不筛选、半年前活跃、近半年活跃、5月内活跃、4月内活跃、3月内活跃、
  2月内活跃、本月活跃、2周内活跃、本周活跃、3日内活跃；内部仍映射为 0-10，禁止在 UI/预览里
  显示“N 档”。
- **用户协议只有一份源**：正文在 `packages/landing-page`，首次运行界面用 iframe 加载
  `landing-page/page.html#/term-of-use`，安装器构建通过
  `packages/ui/scripts/build-nsis-installer.ps1` 把同一份产物传给 NSIS。不要在 UI 页面里另写条款，
  也不要在 NSIS 仓库里维护产品条款。iframe 与外层只经 `postMessage`
  （`geekgeekrun:check-agreement` → `...agreement-result`）通信，两层 `file://` 下不能直接调
  `contentWindow` 上的函数。外链：iframe 内发 `geekgeekrun:open-external` 给父窗口；安装器顶层导航到
  `ggr-open-external:<url>`，由 NSIS 宿主拦截并用系统浏览器打开。

## 运行时数据与配置

- 运行时目录：`~/.geekgeekrun/`（`os.homedir()` 下），配置在 `~/.geekgeekrun/config/`
- 配置文件模板：`packages/geek-auto-start-chat-with-boss/default-config-file/`
  （`boss.json`、`dingtalk.json`、`llm.json`）
- 存储模板（cookie / localStorage 等）：`.../default-storage-file/`
- 首次运行会用模板初始化用户目录下的实际配置（见 `runtime-file-utils.mjs`）
- 本地数据库 `database.sqlite` 已 gitignore
- **`GEEKGEEKRUN_HOME`**：覆盖运行时根目录（见 `packages/utils/runtime-dir.mjs`）。
  进程入口调 `normalizeRuntimeDirEnv()` 解析为绝对路径并写回环境变量，使 spawn 出的
  子进程继承到同一目录。**测试的隔离就靠它**——要隔离目录就设这个，别去改 HOME 以外的东西
- 守护进程的服务发现走**锁文件**（运行时目录下的 `run/daemon.lock`，含端口与令牌），
  不是环境变量——守护进程重启后端口与令牌会变，环境变量会拿到旧值
- 配置读写**优先经守护进程的 `/api/config` 端点**（白名单 + 原子写 + `config-updated` 广播）；
  守护进程不可达时界面退化为直接落盘并打日志（见 `ui/src/main/features/config-store.ts`）。
  凭据类 storage 文件（cookie / localStorage）**刻意不在白名单内**
- **跨进程埋点（analytics）**：共享客户端在 `packages/utils/analytics/`，UI 主进程 / daemon / worker / mcp 共用；会话文件在运行时目录 `run/analytics-session.json`，队列在 `analytics/queue/`。凭证由 `scripts/steps/generate-analytics-credentials.mjs` 从 `VITE_APP_GTAG_MEASUREMENT_ID` / `VITE_APP_GTAG_API_SECRET` 生成到 gitignore 的 `credentials.generated.json`（UI 构建/开发前置步骤自动执行）；运行时可用 `GEEKGEEKRUN_GTAG_MEASUREMENT_ID` / `GEEKGEEKRUN_GTAG_API_SECRET` 覆盖，`GEEKGEEKRUN_GTAG_DISABLE=1` 全局关闭，`GEEKGEEKRUN_ANALYTICS_STRICT=1` 对未登记事件/参数严格断言；事件注册表在 `packages/utils/analytics/events.mjs`。
- **埋点 JSONL 文件输出（E2E 用）**：设置 `GEEKGEEKRUN_ANALYTICS_OUTPUT_FILE=<绝对路径>` 时，UI 主进程、daemon、worker、MCP 都会把每条事件（含公共参数）逐行追加为 JSONL；没有 GA 凭证时也能只做本地记录、不出网。E2E 夹具默认注入 `test-results/e2e-gtag-events.jsonl` 并设置 `GEEKGEEKRUN_ANALYTICS_LOCAL_ONLY=1`（只写本地文件、不向 GA 上报），可用 `GGR_E2E_ANALYTICS_OUTPUT_FILE` 覆盖输出路径；断言辅助在 `e2e/fixtures/analytics-events.ts`。
- 环境变量：`MAIN_BOSSGEEKGO_RERUN_INTERVAL`（worker 主流程的重跑间隔，默认 5000ms）；
  `GEEKGEEKRUND_BROWSER_LAUNCH_RETRY_BASE_MS`（**只**用于验收浏览器启动退避，把首次等待
  从 5s 压到任意值；默认不设，因子与封顶不可覆盖）

## 约定与注意事项

- **BOSS 直聘薪酬没有「面议」**：所有职位薪酬都属于五类双端区间（月薪 K/年包、元/月、元/周、元/天、元/时）。不要为「面议」或「薪资无法解析」新增筛选、跳过、标记、展示或测试数据分支；遇到非五类文案按异常数据对待，不把它当成产品场景。
- **一律 ESM**：新文件用 `.mjs`（sqlite-plugin / ui 部分为 `.ts`）；JSON import 用 `assert { type: 'json' }`
- **workspace 内部依赖**用 `workspace:*`，跨包引用走包名（如 `@geekgeekrun/utils/sleep.mjs`）
- **只用 pnpm**，不要用 npm / yarn 装依赖（会破坏 workspace 与 lockfile）
- `patches/` 下只剩 `find-chrome-bin` 的 pnpm patch；anonymize-ua 补丁已随 Puppeteer 移除，改依赖时留意
- **原生模块 `better-sqlite3`（ABI 切换）**：它**不是 N-API**，Electron 与 Node 需要各自 ABI 的二进制，同一份 `node_modules` 副本无法兼容两者：
  - **Electron 侧**（`pnpm dev` / `build` / `build:unpack` / `build:win` / E2E 打包产物）需要 electron-vXXX。`pnpm dev` 等命令的前置步骤 `scripts/steps/build-sqlite-plugin.mjs` 会在最后执行 `npx electron-builder install-app-deps`，把 better-sqlite3 重建为 Electron ABI；`build:unpack`（`npmRebuild:false`）随后把它打进 `app.asar`。
  - **Node 侧**（`pnpm start` CLI、`pnpm test:*` vitest）需要 node-vXXX。这些脚本会先跑 `rebuild:better-sqlite3:node`（`scripts/rebuild-better-sqlite3-node.mjs` → `prebuild-install --force`）切回 node ABI。
  - 因此每个入口自愈到自己需要的 ABI；**不要**假设装一次就两边都能用。默认 `pnpm i` 装的是 node ABI 预编译；直接 `pnpm dev` 也没问题，因为其前置步骤会切到 Electron ABI。症状：ABI 不匹配时报「NODE_MODULE_VERSION 115 vs 140」。
- 平台：主要在 **Windows** 上开发运行（`utils/windows-only/`）；shell 为 PowerShell。
  但进程树清理分 POSIX 进程组 / Windows `taskkill /T` 两条分支，
  **Windows 分支在 macOS 上无法验证**——涉及它的改动未在 Windows 上实跑就不算完成
- 分支：默认开发/PR 主分支是 **`feature/ui`**（`origin/HEAD` 指向它），当前工作分支可能是 `master`

## 研发流程（Spec-Driven Development / OpenSpec）

本项目用 **OpenSpec** 做规范驱动开发：**先把意图写成规范，再改代码，最后把规范沉淀回主
spec**。工作区在 `openspec/`；specs 增量生长，不需要预先补齐全量规范。项目上下文见
`openspec/config.yaml`。

### 主循环

```
想法 → /opsx:explore   厘清现状与需求（可选，不产出变更）
     → /opsx:propose   生成变更 → 单独提交：docs(openspec): 提案 X
     → /opsx:apply     按 tasks.md 分组实现 → 每组一个提交：feat(scope): …（第 N 步）
     → /opsx:archive   delta 并入主 spec → 单独提交：chore(openspec): 归档 X
```

提案、实现、归档**各自独立提交**，不混在一起——这样每个提交都能单独回滚，也能一眼看出
「这次是在改计划还是在改代码」。

一个变更（`openspec/changes/<name>/`）的固定构成：

| 文件 | 作用 |
|----|----|
| `proposal.md` | Why / What Changes / Capabilities / Impact |
| `design.md` | Context / Goals-Non-Goals / **Decisions（D1、D2… 逐条编号，便于在代码与提交里引用）** / Risks / Migration Plan |
| `tasks.md` | 分组的可勾选任务；实现时逐条 `[x]`，并把实际做法与偏离原因就地补注 |
| `specs/<capability>/spec.md` | 对主 spec 的 delta：`ADDED` / `MODIFIED` / `REMOVED` requirement |

另两个命令：`/opsx:update` 修订已有变更的计划（**不碰代码**）；`/opsx:sync` 不归档地把
delta 并进主 spec。

### 常用 openspec 命令（CLI v1.11.0，全局安装）

注意 **`npx openspec` 跑不起来**（`could not determine executable to run`），直接用全局命令。

```bash
# —— 日常四条 ——
openspec list                          # 活跃变更 + X/Y 实施进度；--specs 列规范，--json 给脚本
openspec validate <change> --strict    # 提交前的门槛；--all / --changes / --specs 批量校验
openspec show <change>                 # 看单个变更（也能 show spec）
openspec archive <change> --yes        # 归档：delta 并入主 spec，变更移入 changes/archive/
                                       # 纯工装/文档类变更加 --skip-specs（它们本就没有 delta）

# —— 看状态 ——
openspec status --all                  # 计划工件齐不齐（proposal/specs/design/tasks 四件套）
openspec doctor                        # 关系健康度
openspec context                       # 打印当前工作上下文
openspec view                          # 交互式面板（TUI，会占住终端，脚本里别用）

# —— 创建与指令（斜杠命令在底下调的就是这两个） ——
openspec new change <name>             # 只建目录骨架
openspec instructions [artifact] --change <id>   # 输出该工件的详细写作指令

# —— 规范侧 ——
openspec spec list | show <id> | validate <id>

# —— 配置与排查 ——
openspec schemas                       # 列可用工作流 schema（本项目用 spec-driven）
openspec schema which | validate | fork | init
openspec templates                     # 看模板解析到哪
openspec config                        # 全局配置
```

**CLI 里没有 `propose` / `apply`。** 这两个动作由 `.claude/commands/opsx/` 的斜杠命令 +
`.claude/skills/openspec-*` 技能承担，它们在底下调的正是 `new change` 与 `instructions`
——**流程在技能里，底座在 CLI 里**。

`store` / `workset` 两组（多仓注册、个人本地视图）本项目未使用。

另有一条适合挂 pre-commit 的：`openspec validate --archived` 校验**已归档变更是否所有任务
都已勾完**，可以拦住「任务没做完就归档」。

### 进度记在哪

**实施进度的唯一事实来源是 `openspec/changes/<name>/tasks.md` 的勾选框**，`openspec list`
的 X/Y 就是从它算出来的——不要在别处再抄一份数字，抄了必然漂移。

注意 `openspec status` 与 `openspec list` 是**两个维度**，容易混：前者答「计划写全了没」，
后者答「活干到哪了」。工件可以 4/4 齐全而任务才 0/31。

`docs/geekgeekrund-refactor-blueprint.md` 只写命令算不出来的东西——阶段划分、为什么卡住、
停在哪可以回滚；缺陷维度另见 `openspec/KNOWN-ISSUES.md` 的状态列。

### 归档会让未落地的 delta 失效

**每归档一个变更，其它尚未实现的变更的 delta 就可能失效。** `MODIFIED` 是整块替换
requirement，主 spec 里新增的 scenario 会让旧 delta「少了一条」，于是 `validate --strict`
拒绝它。因此：

- delta 要在**临实施前**重取，而不是一次性提前写好一长串；
- 归档后立刻给受影响的变更做 rebase，把新 scenario 抄回去，**scenario 名字必须逐字一致**；
- 这不是缺陷，是这套工具的正常工作方式（`ee67670`、`86a8dab` 两次归档都附带了 rebase）。

### 实施纪律

- **纯搬运与行为变更分开提交。** 先做一次不改行为的移动/提取（读者只需核对 diff 是否等价），
  再在下一个提交里改行为。
- **删除旧实现之前先做等价性比对。** 把旧实现逐字照抄为 `legacy*`，与新实现跑在同一份
  fixture 上逐字段 diff；全绿才允许删。
- **偏离设计要回写。** 实现中发现 design/tasks 想得不周，就改 `design.md` / `tasks.md` 并
  写明为什么偏离——不要默默分叉，让规范和代码悄悄对不上。
- **测试必须能看见失败。** 写完断言先确认它在缺陷存在时确实会红，尤其当 `globalTeardown`
  之类的清理会掩盖残留时。
- **跨平台专项没跑通就不算完成。** Windows 专项在 macOS 上做不了；未验证就在 tasks.md 里
  标注「不具备合并条件」，不要因为单测绿了就当完成。
- **停点要停在可回滚处。** 长变更中途收尾时，停在新旧并存、旧通道原样保留的位置，并把续作
  入口（下一步怎么做、迁移面有哪些文件）写进 tasks.md。

### 验收门槛

实现完成的判据（缺一不可）：`openspec validate <change> --strict` 通过 · `pnpm test:unit`
全绿 · `pnpm test:coverage` 不跌破门槛 · 涉及 UI/打包产物的还要 `build:unpack` 后跑
`pnpm test:e2e`。

### 分支合并与历史重写

- **合入分支时，归档放在分支上、合并放在最后**：分支内按「提案 → 实现 → 归档」收完整，
  再用一次合并提交并入主线。这样合并的语义是「一个做完的变更整体落地」，回滚这颗合并
  就等于完整撤掉该变更，不会在主干上留下「实现了但没归档」的中间态。
- **历史重写要趁早、要少**：只在尚未推送、且只动自己的分支时重排；重写前先建备份分支
  （`backup/<name>-<日期>`）。已推送的分支不要改写——那需要 force-push，会打断他人的引用。
- **当心 delta 冲突**：「分支上归档」的 delta 是对主 spec 的整块替换。两条在途分支若归档
  同一 capability 的 `MODIFIED` requirement，后合并的那条必须在自己的分支上 rebase 并重取
  delta（同「归档会让未落地的 delta 失效」）。
- 已完成的历史重写：2026-11-27 把 llm-usage 的「提案 → 实现 → 归档」收进分支后再合并，
  重排前快照见 `backup/feature-ui-pre-reorder-20261127`。

### 提交与发布

- 提交信息用 **conventional commits**（`feat` / `fix` / `refactor` / `chore` / `docs` + 作用域），
  **正文用中文**，说清楚**为什么**这么改，而不只是改了什么。
- 发布 UI：在干净的 `dev` 分支执行 `pnpm --filter geekgeekrun-ui release -- [--component <name>] <patch|minor|major|x.y.z>`（不带目标版本则交互选择 `patch` / `minor` / `major`；`--component` 默认 `ui`，必须在发布组件注册表 `scripts/release-components.mjs` 中注册，当前只注册了 `ui`，以后 `cli` / `core` / `lib` / `lib-a-b-c` 等按需加表项）。分支名统一为 `releasing/<component>-vX.Y.Z`（`<component>` 允许连字符），tag 为 `<component>-vX.Y.Z`。本地命令只做只读版本计算、从 `dev` 创建发布分支、合入最新 `origin/master`（已最新跳过；冲突则中止并删除分支）并推送分支——**不修改版本文件、不产生本地提交**。`releasing/*` 只触发 `.github/workflows/release-bump.yml`（显示名 `Release Bump`，不触发 `ci.yml`）：单 job 先校验 `origin/master` 祖先关系并用 `node scripts/release-ci.mjs validate` 解析分支名、比较 `package.json` 版本得到 state（`needs-bump` / `bumped`），按需在远端写入该组件版本文件（UI 为 `package.json` 与 `build-info.json`）、提交 `chore(release): <component>-vX.Y.Z`、以 `GITHUB_TOKEN` 推回发布分支，随后以 `gh workflow run` 触发 `.github/workflows/release-publish.yml`（显示名 `Release Publish`，仅 `workflow_dispatch`，顶层只读、仅 `publish` job 有 `contents: write`）。Release Publish 的 `validate` 要求 state=`bumped`，之后跑三平台四架构单测（汇总检查名 `verify`，`master` 规则集必填）→ 四平台构建（build job 构建并上传安装包与 unpacked tar.gz artifact）→ 独立的 `e2e_windows` / `e2e_macos` / `e2e_linux` job（下载对应 unpacked artifact 解压到 `packages/ui/dist/`，安装 Playwright `chromium`/`firefox` 并运行 `pnpm test:e2e`；Linux 额外安装 `xvfb` 与运行库并用 `xvfb-run --auto-servernum` 运行；任一 E2E 失败不发布）→ `publish` 以 `GITHUB_TOKEN` 快进 `master`、打 `<component>-vX.Y.Z` tag、发布 **prerelease** Release（`--prerelease --generate-notes`，等待人工在 GitHub Release 页面取消 prerelease 标记改为正式 Release 后 App 内更新器才可见）、上传产物并删除 `releasing/<component>-vX.Y.Z` 分支；重跑只补传产物、不改已有 Release 的 prerelease 状态；任一步失败不合入不发布、保留分支可重跑。`workflow_dispatch` 需要 workflow 文件位于默认分支 `master`：首次启用前 `master` 上须已存在 `release-bump.yml` 与包含 `workflow_dispatch` 触发的 `release-publish.yml`。`master` ruleset 需开启 `Require status checks to pass`（必填 `verify`）、`Restrict deletions`、`Block force pushes`，其余规则关闭且 bypass 留空。
- **push 只能由用户自己做**：AI 助手不得在响应里建议或引导开发者 push，也不得通过提示词、
  skill 或任何工具调用执行 `git push`（含推分支、推 tag、`--force*`）。AI 只允许陈述
  「当前未推送 / 领先 N 个提交」这类事实；是否推送、何时推送由用户通过命令行或 GUI 自行决定。

### 缺陷 backlog

已核实的代码缺陷记在 `openspec/KNOWN-ISSUES.md`（`OPEN` / `IN-PROGRESS` / `FIXED` + 关联变更），
按需转成 OpenSpec 变更逐个修复。大型重构的阶段划分与进度另见
`docs/geekgeekrund-refactor-blueprint.md`。
