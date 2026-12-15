# boss-zhipin-scraper (v2.4.0) 能力补充与融合说明

日期：2026-12-15。以 `geekgeekrun` 为主项目，对照本地 `boss-zhipin-scraper`（`v2.4.0` / `1614843`）相对于此前 2026-10-22 同步基线（`b8076fc`）的新增能力及剩余能力缺口，原生补齐到 Node.js / Electron / SQLite / Vue 架构中，不引入 Python 运行时，不破坏既有只收集与发送安全边界。

## 补充能力清单

1. **桌面端同范围比较修复 + 显式基准选择（`--diff-base` 对齐）**
   - 抽取共享函数 `sqlitePluginOptionsForConfig`（[job-comparison-scope.mjs](../packages/geek-auto-start-chat-with-boss/job-comparison-scope.mjs)），修复 Electron 桌面 worker（[GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts](../packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts)）此前未向 `SqlitePlugin` 透传 `comparisonScope` 与 `captureNetworkDetails` 的缺口，与 CLI worker 保持完全一致。
   - 新增 `listComparableBaselineRuns`（[job-run-comparison.ts](../packages/sqlite-plugin/src/job-run-comparison.ts)）与 IPC `run-data-job-comparison-baselines`，在 [JobLibrary.vue](../packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue) 增加“对比基准”下拉框，支持在自动最近基准之外显式选择任意较早同范围历史任务。

2. **`boss-zhipin-scraper` v2.4 全字段离线导入 + 招聘者活跃状态与多公司本地过滤**
   - 新增 SQLite 迁移 [1792630200000-ExtendJobImportRecord.ts](../packages/sqlite-plugin/src/migrations/1792630200000-ExtendJobImportRecord.ts)，扩展 `job_import_record` 字段：`bossActiveStatus`、`skillTags`、`welfare`、`companyFilter`、`salarySource`。
   - 升级 [scraper-import.mjs](../packages/ui/src/common/scraper-import.mjs) 与 [ImportDialog.vue](../packages/ui/src/renderer/src/features/RunDataTable/ImportDialog.vue)：解析 `tags`/`tags_list` 到经验与学历，保留 `boss_active_status`、`skills`/`skill_tags`/`job_labels`、`welfare`、`company_filter`；对 `salary_source === 'dom_untrusted'` 显式告警；支持导入前按公司名本地过滤（逗号/中文逗号/顿号分隔）。
   - 在 `jobLibrary`、`favoriteJobs`、[JobLibrary.vue](../packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue)、[JobInfoSnapshot](../packages/ui/src/renderer/src/features/JobInfoSnapshot/index.vue) 和 [JobComparePanel.vue](../packages/ui/src/renderer/src/features/RunDataTable/JobComparePanel.vue) 中统一展示 `bossActiveStatus`（优先取 `boss_active_status_record` 最新记录，回退导入字段）。
   - 在查询引擎 [run-data.ts](../packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/run-data.ts) 与 [FilterBuilder.vue](../packages/ui/src/renderer/src/features/RunDataTable/FilterBuilder.vue) 新增 `containsAny`（包含任一）操作符，并升级 [job-filter-config.mjs](../packages/geek-auto-start-chat-with-boss/job-filter-config.mjs) 的 `companySelections` 支持 `,` / `，` / `、` 多分隔符与大小写不敏感去重。

3. **多维本地岗位市场摘要与求职优化提示词（`job_summary.py` 能力对齐与升级）**
   - 抽取共享分析引擎 [job-summary-engine.mjs](../packages/ui/src/common/job-summary-engine.mjs) 与报告/提示词构造器 [job-summary-report.mjs](../packages/ui/src/common/job-summary-report.mjs)，新增：
     - 月薪分位数统计（`minLowK` / `P25` / `medianLowK` / `P75` / `medianHighK` / `maxHighK` / `medianMidK` / `avgMidK`），并单独统计日薪、时薪、年薪、面议与加密字体薪资，绝不混算单位；
     - 常见薪资区间、经验、学历、地区（兼容 `城市·区·商圈` 与详情完整地址）、高频公司、公司规模、融资阶段、所属行业、招聘者活跃状态与导入技能标签分布；
     - 扩充 AI/工程技能词表（`AI Agent`、`RAG`、`Prompt`、`LangChain`、`MCP`、`微服务`、`分布式`、`高并发` 等）并引入 BOSS 详情页噪音黑名单（过滤竞争力分析、安全提示、工商信息、微信扫码等）。
   - 升级 [JobSummaryPanel.vue](../packages/ui/src/renderer/src/features/RunDataTable/JobSummaryPanel.vue)：支持抽屉内本地多公司过滤、提示词预览、一键复制求职优化提示词、复制 Markdown 摘要及导出 `.md` 报告。不读取本地简历文件，不捏造匹配分。

4. **底层采集、城市码表与浏览器探测加固**
   - [task-browser.mjs](../packages/geek-auto-start-chat-with-boss/task-browser.mjs)：后台最小化窗口最佳努力启用 `Emulation.setFocusEmulationEnabled` 与页面可见性脚本，降低最小化状态无限滚动停滞风险，且不激活窗口、不抢前台焦点。
   - [job-values.cjs](../packages/utils/job-values.cjs) 与 [boss-job-responses.mjs](../packages/geek-auto-start-chat-with-boss/boss-job-responses.mjs)：检测 BOSS 字体反爬 PUA 字符（`\uE030-\uE03F`），在列表/详情响应出现加密薪资时及时暂停，避免脏数据入库；[boss-login.mjs](../packages/utils/boss-login.mjs) 兼容 `body.msg` 回退字段。
   - [city-resolver.mjs](../packages/geek-auto-start-chat-with-boss/city-resolver.mjs)：统一 374 城离线码表（含 `全国` `100010000`）、`市` 后缀别名、9 位码反查、可选 BOSS 在线城市同步及含融资阶段 `801–808` 的完整筛选码表。
   - [browser-candidates.mjs](../packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/browser-candidates.mjs) 与 [puppeteer-executable/index.ts](../packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts)：在 `find-chrome-bin` 未命中时回退探测 Chrome / Chromium / Microsoft Edge 可执行路径。

5. **原生 GeekGeekRun CLI 工具集（`pnpm ggr` / [cli.mjs](../packages/geek-auto-start-chat-with-boss/cli.mjs)）**
   - 提供 `check`、`cities`、`positions`、`filters`、`summary`（支持直读 `public.db` 或外部 scraper JSON/CSV）、`diff`（显式无效 `--diff-base` 报错终止）、`import`（支持 `--dry-run` 与 `--company`）、`export`（支持本软件及 `scraper-json`/`scraper-csv` 双向兼容导出）、`collect`（严格 `collect` 只收集冻结快照与 `--dry-run` 计划校验）。
   - 遇到系统 Node 与 `better-sqlite3` ABI 不一致时，自动透明切换至项目内 Electron（`ELECTRON_RUN_AS_NODE=1`）执行数据库命令。

## 验证边界

- 全部验证使用离线单测、合成 JSON/CSV 与临时隔离 SQLite 数据库完成，未连接真实 BOSS 账号，未发送消息或做站点标记。
