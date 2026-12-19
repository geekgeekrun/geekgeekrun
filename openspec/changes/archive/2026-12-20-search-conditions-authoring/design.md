## Context

- 主配置页（`GeekAutoStartChatWithBoss/index.vue`）的「搜索条件」卡片编辑 `__jobSourceList`（表单形态，带 label 与关键词 children）、`combineRecommendJobFilterType`、`staticCombineRecommendJobFilterConditions` 与 `anyCombineRecommendJobFilter` / `isSkipEmptyConditionForCombineRecommendJobFilter`。保存时 `__jobSourceList` 经 `formatJobSourceFormValueToConfig` 转回 `jobSourceList`。
- 筛选历史/收藏由守护进程 `filter-library.service.ts` 提供，目前 `FILTER_ASSET_KINDS = ['prompt', 'regex']`，表 `filter_history` / `filter_favorite` 的 `kind` 为普通字符串列，内容以 canonical JSON 存储并按 `sha256(kind + '\n' + content)` 去重。
- 大模型调用集中在主进程 `filter-authoring/ipc.ts`（`pickUsableLlmConfig(await readConfig('llm.json'))` + `completes`）。`check-if-llm-config-list-valid` 与 `checkLlmConfigOrGuide` 已是主配置页缺失模型引导的既有约定。
- 向导（OOBE）在确认页保存时已用 `getPreviousBossConfig()` 读取旧配置并写旧筛选历史，随后整体覆盖 `boss.json`；搜索条件步骤只在最后保存时写入 `jobSourceList` / 固定组合条件/遍历方式。因此旧搜索条件必须在确认页首次保存前抓取，否则会被默认值覆盖。

## Goals / Non-Goals

**Goals:**

- 搜索条件可保存为历史/收藏、展示摘要并回填，复用现有抽屉与守护进程表。
- 主配置页与向导都能基于当前筛选条件让大模型生成职位来源与固定组合条件；主配置页缺模型时弹窗引导，向导中缺模型时禁用按钮。
- 向导完成时若搜索条件发生变化，旧搜索条件进入历史；未变化不写、失败不阻断。

**Non-Goals:**

- 不改 `boss.json` 字段结构、不改运行时遍历语义与字段默认值。
- 不新增守护进程表或迁移脚本；`search` 只是既有 `kind` 列的新取值。
- 不改 Prompt / 正则的历史与收藏行为，不把搜索条件混入正则抽屉。
- 不新增独立的搜索条件向导窗口。

## Decisions

### D1 搜索条件快照统一为配置形态

在 `features/JobSourceDragOrderer/search-conditions.ts` 定义快照的规范化、选取、应用、比较与摘要：

- `pickSearchConditions(form)`：优先读表单 `__jobSourceList`（转回配置形态），否则读 `jobSourceList`；统一经 `formatJobSourceConfigToFormValue` → `formatJobSourceFormValueToConfig` 归一为完整三种来源；固定组合行归一为 `city/salary/experience/degree/industry/scale` 六键（缺省 `null`）；自由组合归一为六个数组；布尔字段归一为 boolean。
- `applySearchConditions(form, snapshot)`：只写搜索条件字段，并对 `jobSourceList` 调 `formatJobSourceConfigToFormValue` 补 label。
- `isSameSearchConditions(a, b)`：稳定键序 JSON 比较，用于向导判断「是否更改」。
- `hasSearchConditions(snapshot)`：与默认模板（仅启用 `expect`、固定组合、无条件）比较，用于主面板保存时避免写入空历史。
- `describeSearchConditionsSnapshot(content)`：给抽屉列表输出「标签：值」摘要（启用的来源与关键词、遍历方式、组合条件）。

统一配置形态让历史记录可读、可回填，也让向导旧/新比较不需要处理 label。

### D2 复用筛选历史表，只扩 `kind = search`

`FILTER_ASSET_KINDS` 增加 `search`；`serializeFilterContent` 对 `search` 要求普通对象并按 canonical JSON 存储，`toView` 对 `search` 解析回对象。控制器、`touchFilterAsset` 的 kind 断言与客户端 SDK 类型同步扩展。既有表结构无需迁移，`prompt` / `regex` 的行为不变。

### D3 AI 生成器独立成共享模块并做确定性规范化

新增 `packages/geek-auto-start-chat-with-boss/search-condition-generator.mjs`：

- `buildSearchConditionGenerationMessages(filterForm)`：抽取筛选相关字段（城市、经验、薪资、职位正则、屏蔽/期望公司、活跃度、匹配方式等），system 中给出输出 JSON 协议、职位来源类型与搜索关键词规则、固定组合条件的字段与 BOSS code 表（来自 `job-filter-conditions-20241002.json` 与行业目录），要求不要输出不存在或不确定的 code。
- `normalizeSearchConditionsResult(payload)`：确定性收敛模型输出——来源类型白名单/去重/补齐、关键词去空去重、`search` 无有效关键词强制禁用、全禁用时启用 `expect`；组合条件城市校验 `BOSS_CITY_NAMES`、数字 code 校验枚举、丢弃非法字段并记 `errors`、按非空字段去重、空行保留；遍历方式固定返回 `STATIC_COMBINE (2)`。
- `parseAndNormalizeSearchConditions(content)`：复用 `parseLlmJson`，空响应或非 JSON 抛固定错误码。

主进程 `filter-authoring/ipc.ts` 新增 `generateSearchConditions` handler（`LLM_CONFIG_MISSING`、最多重试 2 次、`extractReasoningContent`），preload 暴露 `window.api.filterAuthoring.generateSearchConditions`。主配置页与向导共用同一通道，输入分别是 `toIpcPlain(formContent)` 与 `toIpcPlain(buildOobePromptForm(state))`。

### D4 主配置页缺模型用既有引导确认框；向导按钮按状态禁用

主配置页点击生成前调用 `checkLlmConfigOrGuide`（复用 `simulate-run-guard.ts`）：缺模型时弹出不可点遮罩/按 Esc 关闭的确认框，确认打开 `llm-config` 窗口后本次不继续。向导里则按 `state.llmIntent === 'yes' && state.llmConfigured` 控制按钮 `disabled`，并用 tooltip 说明原因，避免在向导里再叠一层模态引导。

### D5 历史写入时机

- 主配置页：AI 生成应用成功后立即 `saveSearchHistory(pickSearchConditions(formContent))`；保存配置时并入 `recordFilterHistory()`，与 Prompt/正则写入一起 `await`，保证成功提示出现前历史可查；默认模板不写。所有写入失败只打日志。
- 向导：在 `StepReview.beforeNext` 首次读取 `getPreviousBossConfig()` 时把旧搜索条件快照存入 `state.previousSearchConditions`（已存过则不覆盖，避免回退再前进时读到被覆盖后的默认值）。搜索条件步骤的两个收尾路径（「保存并完成」与「否」直接完成）都构造最终快照与旧快照比较，不同则把旧快照以 `kind = search` 写入历史，相同不写；写入包在 try/catch 内，失败不影响保存/完成。确认页保存新配置本身不写搜索历史。

### D6 向导应用生成结果后阻止城市自动覆盖

向导「按城市自动生成条件」只在当前条件仍是上次自动生成结果时生效（`syncStaticConditionsFromCities`）。应用 AI 结果后把 `state.staticConditionsSourceCities` 清空；由于生成结果通常不等于旧自动快照，后续返回/进入不会被城市覆盖。若模型返回空条件数组，则视为未编辑，仍允许下一次进入按城市重建。

## Risks / Trade-offs

- [模型生成的关键词或组合条件不合适] → 结果直接回填但用户可在表单继续编辑；规范化会丢弃非法 code/城市并提示错误；应用后写入历史便于找回之前条件。
- [AI 生成会把遍历方式切为固定组合] → 这是固定组合条件生效的前提；历史快照会保存切换前用户的自由组合设置，回填可恢复，且有规范化错误列表提示。
- [抽屉列表摘要可能较长] → 摘要沿用现有 3 行截断样式，完整内容通过回填查看。
- [历史表 `kind` 无数据库级约束] → 服务层与控制器统一走 `assertFilterKind` 白名单校验，未知 kind 仍拒绝。

## Migration Plan

无数据迁移。已在库中的 `filter_history` / `filter_favorite` 行保持原样；新功能只写入 `kind = 'search'` 行。回滚代码后这些行因 kind 不再被接受而在服务层不可见，且不影响 `prompt` / `regex` 记录。
