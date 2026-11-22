## Why

AI 筛选模式下，mock 预览页的城市、薪资、工作经验等字段高亮仍由 `boss.json` 的结构化条件
（`expectCityList` / `expectWorkExpList` / 薪资上下限 / 职位正则）计算。但 AI 模式下用户的实际
要求是自由文本 Prompt——Prompt 里写了「杭州」，结构化城市清单里没有（或已过期），页面就把
杭州标成红色，与同一张卡片上的「AI 通过 / AI匹配度 95%」直接矛盾。

`filter-preview.mjs` 顶部注释已经约定「AI 模式只展示公司高亮等确定性信息」，但实现仍然把
全部 `fieldMatches` 下发给页面。用户看到的红色不是 AI 的结论，而是旧结构化配置的残留。

## What Changes

- AI 模式下，城市 / 薪资 / 工作经验 / BOSS 活跃度 / 职位名称 / 职位类型 / 职位描述的高亮改由
  **AI 判定**驱动，MUST NOT 再使用结构化筛选条件推断。
  - 详情阶段 `match`：上述字段标为符合（淡绿）；职位描述保持中性，避免整段长文本变绿。
  - `mismatch`：只把 `reasonType` 指向的字段标红，其余字段保持中性。
  - 列表阶段 `match`（仅表示「进入详情复核」）、`unknown`、无判定：全部中性。
- 公司白/黑名单高亮保持确定性，继续按 `expectCompanies` / `blockCompanyNameRegExpStr` 展示。
- 字符串/正则模式的高亮行为完全不变。
- 新增纯函数 `aiDecisionFieldMatches(state)`，两个组件共用并补单测。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 新增「AI 模式下的字段高亮以 AI 判定为准」要求——AI 模式不得再用结构化
  条件推断字段高亮；通过 / 不通过 / 待复核 / 未知四种状态分别对应绿、原因字段红、中性、中性。

## Impact

- `packages/mock-boss-site/src/utils/filter-highlight.mjs`（新增 `aiDecisionFieldMatches`）
- `packages/mock-boss-site/src/components/PageJobsMain.vue`（列表卡片高亮）
- `packages/mock-boss-site/src/components/JobDetail.vue`（详情面板高亮）
- `packages/mock-boss-site/src/utils/filter-highlight.test.mjs`（新增单测）
- `openspec/KNOWN-ISSUES.md`（记录 KI-47）
- 不改 AI Prompt、判定逻辑、缓存或正则模式；只影响 mock 预览页的字段配色。
