## Context

见 `proposal.md - Why`。与设计相关的现状约束：

- `buildFilterPreview` 在 AI 模式下仍调用 `computeFieldMatches`，把 `city` / `experience` /
  `salary` / `jobName` / `jobType` / `jobDesc` / `active` 按结构化配置算成布尔值；
  `PageJobsMain.vue` 与 `JobDetail.vue` 直接用这些值给字段上色。
- AI 判定结果在 `/mock/filter-preview` 的 `aiVerification.jobs[jobId]` 里，结构为
  `{ stage: 'list' | 'detail', decision: { status, reasonType, matchScore, explain, reason } }`。
  `status` 为 `match` / `mismatch` / `unknown`；列表阶段 `match` 只表示「进入详情复核」。
- 公司白/黑名单高亮由 `highlightCompanyName` 单独处理，语义与 AI Prompt 无关。
- 字符串 / 正则模式依赖 `fieldMatches` 做逐字段绿/红，行为不能变。

## Goals / Non-Goals

**Goals:**

- AI 模式下，字段高亮与 AI 判定一致：通过为绿、不通过只红原因字段、待复核/未知为中性。
- Prompt 与结构化配置不一致时（如 Prompt 含杭州、`expectCityList` 不含），不再出现误红。
- 逻辑只维护一份，列表卡片与详情面板共用。

**Non-Goals:**

- 不解析自由文本 Prompt 去推断哪些字段被要求。
- 不改变 AI 判定逻辑、Prompt、缓存或 `reasonType` 枚举。
- 不改变字符串/正则模式的任何高亮。
- 不改变公司白/黑名单高亮。

## Decisions

### D1：用 AI 判定驱动，而不是解析 Prompt 或继续读结构化配置

AI 模式下用户要求是自由文本，解析「工作城市：…」这类行只能覆盖向导生成的 Prompt，手写
Prompt 会漏；继续读 `expectCityList` 则正是本次误红的来源。AI 判定是唯一的最终结论，直接用它
决定配色最可靠。公司白/黑名单不在此列：它是用户显式配置的确定性规则，与 Prompt 无关。

### D2：四种状态分别对应绿 / 红 / 中性 / 中性

- 详情阶段 `match`：相关字段淡绿，表示 AI 认为这些维度没有阻碍投递；
- `mismatch`：只把 `reasonType` 指向的字段标红，其余中性，避免「一个原因导致整页全红」；
- 列表阶段 `match`：只是「进入详情复核」，不是最终通过，全部中性，避免过早给用户「已通过」的
  错觉；
- `unknown` / 无判定：全部中性。

### D3：通过时职位描述保持中性

职位描述通常很长，整段变绿会在视觉上压过真正的结论。通过时描述保持中性；只有
`reasonType === 'jobDetail'` 时整段标红，用来指出「描述与方向不符」。职位名称/类型仍然按
通过/不通过着色。

### D4：抽取纯函数，列表与详情共用

在 `filter-highlight.mjs` 新增 `aiDecisionFieldMatches(state)`，返回 AI 相关字段的覆盖值
（`true` / `false` / `null`），调用方与服务端 `fieldMatches` 做浅合并：AI 值覆盖结构化值，
`companyAllow` / `companyBlock` 保留服务端的确定性结果。纯函数便于单测，也避免两个组件各自
写一套映射。

## Risks / Trade-offs

- **字段配色不再精确到每个条件** → 配色只表达 AI 的最终结论；AI 见解、原因与处置标签仍是
  主信息。对调试页足够。
- **列表阶段匹配不标绿** → 用户可能觉得「怎么没颜色」，但「待详情评估」标签会说明原因；
  这比提前标绿更准确。
- **`reasonType` 可能不准确** → 红字段可能指错，但 AI 原因标签会写出具体原因；后续若需要更细
  的字段级判定，可让模型返回逐字段结果，属于另一个变更。
- **公司高亮与 AI 结论可能不一致** → 公司白/黑名单是用户显式配置，保持确定性是刻意选择；
  AI 若因公司原因判不符，`reasonType=company` 时仍会把公司标红。

## Migration Plan

1. 发布 mock 预览页代码：AI 模式改用 `aiDecisionFieldMatches`，正则模式不变。
2. 无需数据迁移；旧缓存结果继续可用，页面按新规则着色。
3. 回滚：移除 AI 模式分支即可恢复旧行为。
