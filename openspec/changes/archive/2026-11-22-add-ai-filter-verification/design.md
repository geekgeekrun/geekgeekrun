## Context

见 proposal.md 的 Why。实现相关的现状：

- 「测试筛选条件」打开的是 `mock-boss-site` 的职位列表页（独立 `BrowserWindow`，`contextIsolation: true`、无 preload），页面只通过 HTTP 访问自己的 Vite dev server；配置页把当前表单写进临时 `boss.json`，并每秒轮询 `/mock/filter-preview`。
- `jobFilterMatchType=ai` 时，`server/filter-preview.mjs` 只能返回 `action: 'unknown'`，因为本地无法预测模型结果。
- 主流程的 AI 判定集中在 `llm-job-filter.mjs`：`classifyJobListWithLlm`（列表粗筛，一次多职位）与 `classifyJobDetailWithLlm`（详情单职位），并带重试与规范化。
- 「用当前配置模拟运行」由 UI 主进程以 `GEEKGEEKRUN_DRY_RUN=1` 启动 worker；`sqlite-plugin/daemon-client` 在 dry-run 下把 AI 匹配记录等写入全部丢弃，判定只在进程内存里。
- 打包版没有 mock 站点：`isMockPreviewSupported()` 直接排除 `app.isPackaged`，`electron-builder.yml` 也没有 `extraResources`；mock 的职位数据用本机 `sqlite3` CLI 读取，客户机器上通常没有。
- 旧的 `FilterMatchTestDialog` 因维护第二套判定与失真的预置职位已在 `261e4087` 下线；本次不得再引入分叉实现。

## Goals / Non-Goals

**Goals:**

- 两个入口在正式包中可见、可用，且行为与开发环境一致。
- 用一份共享的判定实现和一份共享的缓存，同时服务 mock 预览与模拟运行。
- 让「Prompt 改了」和「职位变了」成为缓存的天然失效条件，而不是靠手工清理。
- 让批量验证可预估成本、可看进度、可取消，且不阻塞预览页其他交互。

**Non-Goals:**

- 不改变真实运行（非 dry-run）的 AI 判定行为，也不让真实运行读写该缓存。
- 不模拟页面交互（滚动、筛选项、标记 BOSS），只验证筛选判定本身。
- 不把 AI 验证结果写入业务表。
- 不复刻「职位匹配测试」弹窗，也不恢复预置职位数据。
- 不把本地预览服务暴露到局域网；只绑定回环地址。

## Decisions

### D1 · 预览与模拟环境随安装包发布，开发与正式共用一套 API

正式包构建 `mock-boss-site` 的静态产物（`vite build`），并随包分发一个纯 JS 的本地 HTTP 服务：

- 静态资源：`/`、`/web/geek/jobs`（SPA fallback）与 Vite 构建出的 `assets/`；
- 假后端：`/wapi/*`、`/mock/state`、`/mock/reset`、`/mock/filter-preview`、`/mock/ai-filter-verification*`；
- 绑定 `127.0.0.1` + 随机端口，启动方式与现有 dev server 相同（UI 主进程 spawn）。

开发环境继续用 Vite dev server。为了避免两套后端分叉，把 `mock-api-plugin.mjs` 里的请求处理抽成与传输无关的 `createMockApiHandler()`，Vite 插件与本地 HTTP 服务都只做「解析请求 → 调 handler → 写响应」。

理由：这是唯一能同时满足「保留现有预览 UX」与「正式包可用」的方案。另起原生验证页会改变交互，也仍要为模拟运行保留一个浏览器目标。

替代方案：

- **原生验证页 + 本地快照模拟**：改动小一些，但「模拟运行」不再是浏览器端到端模拟，语义变化。
- **只把静态产物塞进 asar、由 Electron 协议提供**：worker 用 Puppeteer 访问不到 Electron 自定义协议，模拟运行无法工作。

### D2 · 职位数据统一取数顺序：daemon 快照优先，CLI / 随包兜底

开发 Vite 与正式本地服务共用 `server/job-source.mjs`，按同一顺序取数：

1. `MOCK_JOBS_SOURCE=json` 或显式指定 `MOCK_JOBS_JSON_PATH`：强制读内置/指定 JSON（E2E 与无库场景）；
2. 请求 daemon 的预览职位快照端点，拿到与现有 `readRowsForJobs` 同构的 `{ jobJson, bossJson, companyJson, activeStatus }` 行，交给现有 `buildJobs()` 构建列表与详情；
3. daemon 不可达或没有可用职位时，尝试用本机 `sqlite3` CLI 读取 `public.db`；
4. 仍失败时回退到随包分发的 `data/jobs.json`。

开发态的首个数据请求 SHALL 等待一次 daemon 快照；正式服务 SHALL 在开始监听前先取一次快照，之后定期刷新。这样 Windows 上没有 `sqlite3` CLI 时不会静默停在 62 条初始数据，正式包也不会因为「先监听、后取数」而让预览页先加载到随包数据。

daemon 侧新增只读端点，用数据库连接执行与 mock 现有 SQL 等价的查询；不把 `mock-boss-site` 作为 daemon 依赖，避免把前端/测试包拖进守护进程。

### D3 · 验证服务运行在本地预览服务进程

批量验证任务、prompt 哈希校验、模型调用都放在本地预览服务里；daemon 只负责缓存读写与职位快照。

理由：

- 预览窗口没有 preload，只能通过 HTTP 访问自己的服务；预览服务本来就要提供 `/mock/*`。
- 模型调用是长任务，放在 daemon 会把长请求和 LLM 依赖塞进守护进程；放在渲染层则会暴露密钥与模型调用能力。
- 预览服务是随包分发的纯 JS 进程，读取 `$GEEKGEEKRUN_HOME/config/llm.json` 即可复用现有模型配置。

### D4 · 判定复用 `llm-job-filter.mjs`，两阶段

验证任务按主流程分两阶段：

1. **列表阶段**：对所选职位调用 `classifyJobListWithLlm`（按批），得到 `match / mismatch / unknown`；
2. **详情阶段**：仅对列表 `match` 的职位调用 `classifyJobDetailWithLlm`，得到最终判定。

最终结果映射：列表 `mismatch` → 不通过（带原因类别）；列表 `unknown` → 信息不足；列表 `match` + 详情 `match` → 通过；列表 `match` + 详情 `mismatch` → 不通过；详情 `unknown` → 信息不足。失败重试沿用 `requestLlmJsonWithRetry` 的语义，重试耗尽时任务标记失败并在页面提示，不静默当作通过。

职位视图同样复用 `toListJobView` / `toDetailJobView`，保证发给模型的字段与主流程一致。

### D5 · 缓存存 daemon 的 SQLite 表，内容哈希为唯一 key，LRU 清理

新增表 `ai_filter_verification_cache`：

| 列 | 说明 |
|---|---|
| `id` | 自增主键 |
| `cache_key` | 唯一索引；`sha256(stage|provider origin|model|filter-prompt-v{LLM_FILTER_PROMPT_VERSION}|prompt|jobSnapshot)` |
| `stage` | `list` / `detail` |
| `prompt_hash` | 便于按 Prompt 统计与排查 |
| `model` | 模型 id |
| `encrypt_job_id` | 职位 id（可空） |
| `job_hash` | 职位字段哈希 |
| `decision_json` | 规范化后的判定 JSON |
| `created_at` | 首次写入时间 |
| `last_used_at` | 最近命中时间，LRU 依据 |
| `use_count` | 命中次数 |

- 列表阶段字段：`id, company, jobName, experience, degree, salary, city`；
- 详情阶段字段：`company, jobName, positionName, postDescription, activeTimeDesc, experience, degree, salary, city`；
- `decision_json` 与 `normalizeListDecision` / `normalizeDetailDecision` 的输出同构，不含 `thinkingContent`，也不含任何凭据；`unknown` 也会写入缓存，避免同一职位反复请求。业务侧 `ai_match_record` 仍按原规则不落 `unknown`。
- `LLM_FILTER_PROMPT_VERSION` 由 `llm-job-filter.mjs` 提供。只改 system 判定口径、不改用户 Prompt 时，旧判定必须失效；该版本随 `fix-ai-salary-interval-semantics` 引入，改口径时递增。
- 规范层面的版本语义只写在 `fix-ai-salary-interval-semantics` 的 data-persistence requirement「AI 验证缓存的判定口径版本」里；本变更的 data-persistence delta 只描述表结构、容量与读写，不再重复定义版本，避免两份变更归档后留下两条同义 requirement。

端点（均走 daemon 的 Bearer token）：

- `POST /api/filter-verification/cache/batch-get`：按 `keys` 批量取，返回命中项并更新 `last_used_at`（同一 key 每小时最多 touch 一次，避免命中即写放大）；
- `POST /api/filter-verification/cache/upsert`：批量 upsert；写入后若总条数超过 10000，删除 `last_used_at` 最旧的超额条目；
- `POST /api/filter-verification/cache/prune`：删除 30 天未使用的条目（写入时低概率触发，或手动触发）。

**dry-run 例外**：缓存不是业务数据，模拟运行也需要读写它。缓存客户端直接读 `run/daemon.lock` 后发 HTTP，不走 `daemon-client` 的 `GEEKGEEKRUN_DRY_RUN` 丢弃逻辑；在代码与注释里明确这一点，避免被误认为绕过了业务写入守卫。

理由：对客功能不能再依赖单机 JSON 文件；DB 提供唯一约束、事务、索引与真正的 LRU，daemon 也已经是唯一的业务库写入方。代价是新增实体/迁移/端点与一次 dry-run 语义说明。

### D6 · 失效由哈希自然完成，任务级再固化一次 Prompt

- Prompt 修改、切换模型、判定口径版本变化或职位字段更新 → key 变化 → 查不到旧条目 → 页面显示「待AI评估」。旧条目留着直到被 LRU/TTL 清理。
- 预览页把当前配置计算出的 `promptHash` 与缓存条目/任务比对；不一致时即使旧条目存在也展示为「Prompt 已变更，需重新评估」。
- 评估任务启动时固化 `promptHash`、模型与判定口径版本；每发起一次新的模型请求前重新读取当前配置，若哈希/版本已变则停止后续请求，任务标记 `cancelled`，已产出的结果按旧哈希保留但不再展示为有效结论。

### D7 · 批量评估用异步任务 + 轮询

端点：

- `POST /mock/ai-filter-verification`：请求体 `{ jobIds, scope: 'full' | 'list', useCache }`，返回 `{ taskId, promptHash, cachedCount, requestPlan }`；`requestPlan` 给出预计新增的列表批次与详情调用数。
- `GET /mock/ai-filter-verification?taskId=...`：返回任务状态 `running | completed | cancelled | failed`、错误信息、`useCache`、`pendingJobIds` 与每个职位的 `stage`、状态、判定。
- `POST /mock/ai-filter-verification/cancel`：取消任务，未开始的模型请求不再发出。

列表请求按每批 20 条分组，详情逐条串行、请求间留短延迟；同一 `promptHash + jobIds + useCache` 的重复提交合并到已有任务。预览页复用现有的 1 秒轮询同时拉 `filter-preview` 与评估任务，避免再加一套定时器。

预览页提供「使用缓存结果」开关，默认勾选。取消勾选时任务跳过缓存读取（`skipCacheRead`），全部目标职位重新请求模型；新结果仍回写并覆盖缓存。预检在取消勾选时把缓存命中数视为 0，按全部重新请求给出计划。任务状态记录 `useCache` 与 `pendingJobIds`：未使用缓存时，仍在判定的职位即使已有旧缓存也显示「AI正在评估」，不直接展示旧结论；使用缓存且已有结果时只展示缓存结果。

### D8 · 模拟运行读写同一缓存并回显

`mock-preview.ts` 在启动模拟运行时注入 `GEEKGEEKRUN_AI_FILTER_CACHE=readwrite`（仅 AI 模式需要，注入无害）。worker 中：

- 列表阶段对每个待判定职位先查缓存，命中直接写入 `llmListDecisionByJobId` 与 `llmListAnalyzedJobIds`；未命中的才组批请求，响应后回写。
- 详情阶段请求前查缓存，命中直接用；未命中请求后回写。
- 未设置该变量（真实运行）时行为与现在完全一致。
- 缓存写失败只打日志，不能挡住开聊或标记；缓存读失败按未命中。
- 模拟运行没有单独的缓存开关；要强制刷新，需要改变 Prompt、模型、职位字段或清理缓存。

AI 模式下点击「用当前配置模拟运行」时，**不再自动打开预览窗口**，只启动 worker 的浏览器（mock 站点由本地服务提供，运行本身不需要预览窗口）。若用户此前已用「测试筛选条件」打开预览，worker 写入的缓存会被预览的 1 秒轮询读到，卡片状态实时更新；运行结束在主界面提示结果已更新（未打开预览时提示可点「测试筛选条件」查看）。主界面不重复实现结果列表。

### D9 · 结果展示口径

- 卡片：`AI 通过（分数）` / `AI 不通过（原因类别）` / `信息不足` / `待AI评估` / `AI正在评估` / `AI评估结果来自缓存` / `待详情评估` / `详情评估中`。
- 详情面板：匹配度、原因类别、`explain`、`reason`；不展示 `thinkingContent`。
- 页头工具栏：`已选 N 个`、`全选当前列表`、`清空`、`AI 评估所选`；仅 AI 模式展示。
- 确认弹窗必须写明「会消耗模型额度」以及缓存命中数 / 预计新增调用数；缺少可用 `llm.json` 配置时拒绝执行并给出主界面配置入口的提示。
- 面向用户统一使用「评估」；内部标识保持 `verification` / `verify`（见 D12）。

### D10 · 正式包与开发环境行为一致的保证

- 共用 `createMockApiHandler()`、`buildJobs()`、`filter-preview.mjs` 与 `llm-job-filter.mjs`；正式服务不另写一套路由或判定。
- 职位数据顺序在开发与正式完全一致：daemon 快照 → `sqlite3` CLI → 随包 JSON；开发态等首个快照，正式服务监听前取一次快照并定期刷新。
- 预览服务启动参数（`MOCK_BOSS_CONFIG` 临时配置、`MOCK_JOBS_COUNT=500`、端口探测、就绪等待、窗口尺寸与标题）与 dev 路径保持一致。
- 新增一致性契约测试：对同一组请求分别打到 Vite dev server 与正式本地服务，比较 `/mock/filter-preview`、职位列表、职位详情、`/mock/state` 的 JSON（忽略时间戳）；AI 评估端点用注入的假模型响应比较任务状态与结果。
- 正式包 E2E 覆盖：两个按钮可见、打开预览、批量评估、Prompt 失效、模拟运行复用缓存。

### D11 · 打包与启动

- 构建脚本先生成 `packages/mock-boss-site/dist`；`electron-builder.yml` 用 `extraResources` 把它复制到 `resources/mock-boss-site/`。
- 本地预览服务用 esbuild 打成单个纯 JS 文件（不含 native 模块），随 `extraResources` 或应用 `out/` 分发；UI 主进程用 `process.execPath` + `ELECTRON_RUN_AS_NODE=1` 启动它。
- `resolveMockPackageDir()` 在 `app.isPackaged` 时解析 `process.resourcesPath/mock-boss-site`；`isMockPreviewSupported()` 改为检查静态资源与服务脚本是否存在，不再要求非打包环境。
- 服务只绑定 `127.0.0.1`，端口随机分配；不提供鉴权，依赖回环绑定与随机端口降低本地误访问风险。

### D12 · 用户文案用「评估」，内部标识保持 verification

面向用户的 AI 判定文案统一为「评估」：待AI评估、AI正在评估、AI评估结果来自缓存、待详情评估、详情评估中、开始评估。接口路径 `/mock/ai-filter-verification`、缓存表 `ai_filter_verification_cache`、类名与脚本名保持 `verification` / `verify`，避免为了文案改名扩大迁移面。

## Risks / Trade-offs

- **[正式包多一个本地 HTTP 服务]** 增加启动/清理与端口占用面 → 复用现有 `getFreePort`、进程树清理与 `before-quit` 兜底；服务崩溃时预览窗口提示并允许重开。
- **[开发与正式两套启动方式仍可能漂移]** → 共用 handler 与构建器；增加一致性契约测试，比较响应而不是只比较代码路径。
- **[daemon 不可达时预览无职位数据]** → 先尝试 `sqlite3` CLI，再回退随包 JSON；页面标注数据来源，缓存不可用时按未命中处理。
- **[缓存与真实运行可能不一致]** 模型输出有随机性，且评估不模拟页面交互、列表顺序、去重与 sage time → UI 明确标注「只评估筛选判定」；key 含模型名与判定口径版本，换模型或改口径自动失效。
- **[缓存表增长]** → 10000 条上限、30 天 TTL、`last_used_at` 索引与 LRU 删除。
- **[用户误以为取消「使用缓存结果」就不写缓存]** → UI 与文档明确：取消勾选只跳过读取，新结果仍回写刷新缓存。
- **[文案与内部标识不一致]** → 用户文案统一「评估」，接口/表名/脚本保持 `verification`；D12 记录该约定。
- **[dry-run 写缓存被视为破坏只读承诺]** → 在代码注释、文档与 UI 文案中区分「业务数据」与「验证缓存」；E2E 断言业务表无新增记录。
- **[本地服务无鉴权]** → 仅绑定回环地址与随机端口；不提供跨机访问。
- **[打包体积增加]** mock 站点是轻量 Vue 2 静态产物；相比把预览页重写为原生界面，维护成本更低。
- **[与 `add-prompt-and-filter-tooling` 的 delta 冲突]** 该变更的「职位匹配测试窗口」requirement 仍在未归档 delta 中，而实现已删除 → 本变更声明由 mock 预览取代；归档任一变更前先处理该 delta 与对应已勾选任务。

## Migration Plan

1. 先合入 daemon 的缓存表/端点与预览快照端点（纯新增，不改业务行为）。
2. 再合入共享缓存客户端与 worker 的模拟运行接入（由环境变量控制，真实运行不变）。
3. 然后把 mock API handler 抽离，补正式本地服务与打包配置，去掉 `!app.isPackaged` 限制。
4. 最后接入预览页的多选/批量验证 UI 与模拟运行联动，补契约测试与正式包 E2E。
5. 回滚：去掉 `GEEKGEEKRUN_AI_FILTER_CACHE` 注入即恢复原模拟行为；关闭 `extraResources` 与按钮可见性即回到旧状态；缓存表可保留（无业务影响），必要时用迁移删除。

## Open Questions

（无）
