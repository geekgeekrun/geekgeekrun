## Context

见 `proposal.md`。当前 `FILTER_EXPLANATION_FIELDS` 含 `jobFilterMatchType`/`jobFilterLlmPrompt`，提示词也包含 AI 模式说明。入口在字符串/正则页，解释范围应是该卡片内的正则筛选字段。

## Decisions

### D1 · 精确白名单

只允许以下 12 个键：

`expectCompanies`、`blockCompanyNameRegExpStr`、`expectCityList`、`expectSalaryCalculateWay`、`expectSalaryLow`、`expectSalaryHigh`、`expectWorkExpList`、`jobDetailRegExpMatchLogic`、`expectJobNameRegExpStr`、`expectJobTypeRegExpStr`、`expectJobDescRegExpStr`、`markAsNotActiveSelectedTimeRange`。

其它字段（`jobFilterMatchType`、`jobFilterLlmPrompt`、钉钉 token、cookie、LLM 配置、推荐流组合条件等）一律不进入载荷。

### D2 · 提示词只讲正则模式

删除 AI 模式与 Prompt 的字段说明和匹配段落；匹配过程只保留公司白名单/黑名单、城市、经验、职位详情三正则、薪资区间、活跃度。避免模型解释未发送的字段。

### D3 · 范围为 UI 可见字段

弹窗底部注明解读范围仅限「职位列表筛选条件」卡片中的上述字段，不含推荐流组合条件与 AI 匹配 Prompt。

## Risks / Trade-offs

- 用户若想解释 AI Prompt，需要另开入口或后续扩展；当前保持范围清晰。
- 白名单与 `filter-evaluator` 字段保持一致；新增筛选字段时需同步更新。
