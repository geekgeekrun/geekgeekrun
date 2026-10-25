## MODIFIED Requirements

### Requirement: boss.json 自动开聊主配置字段

`boss.json` SHALL 作为自动开聊核心的主配置，覆盖推荐流筛选组合（`combineRecommendJobFilterType`、`anyCombineRecommendJobFilter`、`staticCombineRecommendJobFilterConditions`）、职位匹配正则（`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`，及旧版单一 `expectJobRegExpStr` 回退）、城市/薪资/工作年限过滤与不匹配策略、活跃度判定（`jobNotActiveStrategy`、`markAsNotActiveSelectedTimeRange`）、职位来源（`jobSourceList`）、节流（`isSageTimeEnabled` / `sageTimeOpTimes` / `sageTimePauseMinute`）、屏蔽公司名（`blockCompanyNameRegExpStr`）、AI 职位筛选方式（`jobFilterMatchType`：`regex` / `ai`）与 Prompt（`jobFilterLlmPrompt`，仅 `ai` 且非空时启用）、Prompt 生成方式（`filterPromptGenerationMode`：`local` / `llm`，缺省按 `local` 处理）、无回复催单（`autoReminder` 子对象）以及共用配置路由开关（`fieldsForUseCommonConfig`）。枚举型字段的数值含义 SHALL 引用 `sqlite-plugin/src/enums.ts` 的取值。系统 MUST 允许 `index.mjs` 以 `?? 默认值` 形式读取模板中未声明的键（如 `expectSalaryLow/High`、`expectWorkExpList` 等），这些键仅在 UI 写入后落盘，在此之前由代码默认值兜底，因此模板不是「全部可用配置」的完整清单。

#### Scenario: 旧版单一正则回退填充三分字段

- **WHEN** `boss.json` 仅填写了 `expectJobRegExpStr`，`expectJobName/Type/DescRegExpStr` 三者均为空，且 `fieldsForUseCommonConfig.jobDetail` 未开启（职位详情走 boss.json 私有来源）
- **THEN** 系统用旧版单一正则回退填充职位名、类别、描述三个分字段

#### Scenario: 模板未声明的键由默认值兜底

- **WHEN** 自动开聊核心读取 `expectSalaryLow` 等模板中不存在的键
- **THEN** 系统以代码内的默认值兜底，不因键缺失而报错

#### Scenario: 节流暂停时长为零时关闭节流

- **WHEN** `sageTimePauseMinute` 被设为 `0`
- **THEN** 系统关闭「贤者时间」节流

#### Scenario: Prompt 生成方式缺省

- **WHEN** `boss.json` 没有 `filterPromptGenerationMode` 字段
- **THEN** 系统 SHALL 按 `local` 处理，生成 Prompt 时不要求配置大语言模型
