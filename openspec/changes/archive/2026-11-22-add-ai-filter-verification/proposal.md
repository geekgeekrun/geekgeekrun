## Why

「测试筛选条件」与「用当前配置模拟运行」是对客功能，但当前 AI 匹配模式下：预览只能显示「AI 判定 · 需运行脚本」的占位；模拟运行虽然真的调用了模型，却在 dry-run 下把判定结果全部丢弃。用户没法在真正开聊前确认一段 Prompt 会怎样筛职位，调 Prompt 只能靠反复跑模拟、再凭记忆比对。

更前置的问题是：**这两个入口目前只存在于开发环境**。渲染层用 `mockPreviewSupported` 隐藏按钮，`isMockPreviewSupported()` 要求 `!app.isPackaged` 且能找到 `packages/mock-boss-site`；`electron-builder.yml` 没有把 mock 站点打进安装包；mock 的职位数据源还依赖本机的 `sqlite3` 命令行。要让对客功能真正可用，必须把预览与模拟环境一起产品化，并保证正式包与开发环境行为一致。

## What Changes

- **AI 模式下可批量评估**：预览页职位卡片支持勾选、全选当前列表与清空；左下角可折叠浮窗提供「AI 评估所选」。确认本次新增的模型调用次数后，按主流程的「列表粗筛 → 详情复核」两阶段判定所选职位，逐卡展示通过 / 不通过 / 信息不足 / 待AI评估 / AI正在评估 / AI评估结果来自缓存，详情面板展示匹配度与完整理由。
- **缓存落到守护进程数据库**：以「阶段 + 提示词判定口径版本 + 模型 + Prompt + 职位可见字段」的内容哈希为唯一 key，存入 daemon 的 `ai_filter_verification_cache` 表；命中不请求模型。Prompt、模型、职位字段或筛选判定口径变化自动产生新 key，界面回到待AI评估。判定口径版本的设计与规范由 `fix-ai-salary-interval-semantics` 引入，本变更只消费它。预览页提供「使用缓存结果」开关：取消勾选只跳过缓存读取，全部重新请求模型，新结果仍回写刷新缓存。表按 `last_used_at` 做 LRU 淘汰，并有容量与过期上限。
- **模拟运行复用同一份缓存并实时可见**：模拟运行只额外开启缓存读写；命中缓存不调用模型，未命中才请求并回写。判定结果通过 mock 预览轮询展示；运行结束提示可打开预览查看。真实运行默认不读写该缓存。
- **预览与模拟环境随安装包发布**：构建 `mock-boss-site` 静态产物并随包分发；新增可在 Electron 主进程拉起的本地预览服务，提供静态页面、`/wapi` 假后端、筛选预览与 AI 评估端点。职位数据在开发与正式环境统一按「daemon 快照 → sqlite3 CLI → 随包 JSON」取数；正式包不依赖 CLI 才能拿到真实数据。
- **正式包与开发环境效果一致**：开发环境继续用 Vite dev server，正式包用本地预览服务；两者共用同一份 API 请求处理逻辑与职位数据构建逻辑，并通过同一组契约请求比对响应。两个按钮在正式包中可见、可用，窗口尺寸、配置热更新、模拟运行的目标站点行为与开发环境一致。面向用户的 AI 文案统一为「评估」，内部接口/表名/脚本名保持 `verification`。
- **只读边界**：验证与模拟运行都不写 `chat_startup_log` / `mark_as_not_suit_log` 等业务表，不启动真实浏览器开聊，不标记 BOSS。缓存表是独立的验证缓存，不属于业务记录。
- **复用主流程判定**：直接调用 `llm-job-filter.mjs` 的列表/详情分类与规范化逻辑，不复制筛选口径，也不恢复已下线的预置职位弹窗。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 新增 AI 职位筛选的预览评估：AI 模式多选/全选批量评估、两阶段结果展示、内容哈希缓存与 LRU 淘汰、Prompt/模型/判定口径/职位变化后的待AI评估状态、评估中任务取消。
- `auto-chat-core`: 模拟运行在 AI 模式下先查验证缓存、未命中才请求模型并回写；缓存结果可供预览读取；真实运行不读写缓存。
- `desktop-app`: 「测试筛选条件」与「用当前配置模拟运行」在正式包中可用；本地预览服务随包发布，开发与正式构建共用同一套接口与职位数据构建逻辑，行为一致。
- `data-persistence`: 新增 `ai_filter_verification_cache` 表的实体、迁移、按 key 批量读写与 `last_used_at` LRU 清理端点；新增只读的预览职位快照端点，供本地预览服务取数。

## Impact

- **mock-boss-site**：把 `server/mock-api-plugin.mjs` 的请求处理抽成与传输无关的 handler；新增生产用本地 HTTP 服务（静态资源 + `/wapi` + `/mock/*` + AI 验证任务）；`server/job-source.mjs` 支持从 daemon 预览快照取数；`src/components/PageJobsMain.vue`、`JobDetail.vue`、`styles.css` 增加多选、工具栏、结果标签、详情与进度；`scripts/preview-contract.mjs` 补契约断言与开发/正式一致性比对。
- **daemon**：新增 `AiFilterVerificationCache` 实体、迁移、服务与控制器；新增预览职位快照端点（返回 `jobJson` / `bossJson` / `companyJson` / `activeStatus` 行，供现有构建器复用）；缓存端点支持批量 get、upsert、touch 与 LRU 清理。
- **geek-auto-start-chat-with-boss**：新增验证缓存 key 计算与 daemon 缓存客户端（绕过 dry-run 的业务写入守卫，因为缓存不是业务数据）；`index.mjs` 在模拟运行的列表/详情阶段接入缓存；真实运行路径不变；`llm-job-filter.mjs` 的判定口径不在本变更内调整。
- **ui**：`main/features/mock-preview.ts` 支持打包后的预览服务路径与启动方式，去掉 `!app.isPackaged` 限制；**模拟运行不自动打开预览**，预览由「测试筛选条件」单独打开；渲染层恢复两个按钮并调整提示。
- **打包**：构建脚本先生成 mock 站点静态产物；`electron-builder.yml` 通过 `extraResources` 随包分发静态资源与预览服务；预览服务以纯 JS 打包产物运行，不依赖 better-sqlite3；`sqlite3` CLI 只在拿不到 daemon 快照时作可选兜底。
- **数据 / 运行时**：新增缓存表（迁移兼容现有 `database.sqlite`）；缓存上限 10000 条、TTL 30 天，按 `last_used_at` 淘汰；不新增业务记录。
- **测试**：缓存 key/命中/失效/LRU 单测；daemon 缓存与快照端点测试；mock 预览多选、批量验证、缓存、Prompt 失效、任务取消的契约测试；开发 Vite 与正式本地服务的响应一致性测试；正式包 E2E（两个按钮可见、AI 验证可用、模拟运行复用缓存）。
- **规范冲突（已处理）**：`add-prompt-and-filter-tooling` 曾把「职位匹配测试窗口」写进提案与任务，而实现已在 `261e4087` 删除、delta 里也没有对应 requirement；2026-11-22 已清理该变更的提案/任务描述，本变更以 mock 预览为唯一验证界面。
