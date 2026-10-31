## Why

解读功能的载荷此前包含 `jobFilterMatchType` 与 `jobFilterLlmPrompt`。但入口位于「字符串/正则匹配」的筛选条件卡片，用户期望解释的对象只是卡片内可见的字段；把 AI 匹配方式与 Prompt 一并发送会让模型去解释当前并未参与正则筛选的内容，增加噪音，也超出用户预期。

## What Changes

- 解读载荷白名单收敛为两张截图中的字段：
  `expectCompanies`、`blockCompanyNameRegExpStr`、`expectCityList`、`expectSalaryCalculateWay`、`expectSalaryLow`、`expectSalaryHigh`、`expectWorkExpList`、`jobDetailRegExpMatchLogic`、`expectJobNameRegExpStr`、`expectJobTypeRegExpStr`、`expectJobDescRegExpStr`、`markAsNotActiveSelectedTimeRange`。
- MUST NOT 发送 `jobFilterMatchType`、`jobFilterLlmPrompt`，也不发送任何其它表单字段或凭据。
- 系统提示词删除 AI 匹配模式的解释段落，只描述正则模式的匹配过程。
- 弹窗增加解读范围说明，明确只解释这些字段。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 修改「使用大模型解读当前筛选条件」的字段白名单与匹配过程说明范围。

## Impact

- `filter-explainer.mjs`：白名单、字段含义与匹配过程提示词。
- `FilterExplanationDialog.vue`：范围说明文案。
- 单测/E2E 断言载荷不含 `jobFilterMatchType`、`jobFilterLlmPrompt`。
