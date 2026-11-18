## MODIFIED Requirements

### Requirement: boss.json 自动开聊主配置字段

`boss.json` SHALL 作为自动开聊核心的主配置，覆盖推荐流筛选组合（`combineRecommendJobFilterType`、`anyCombineRecommendJobFilter`、`staticCombineRecommendJobFilterConditions`）、职位匹配正则（`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`，及旧版单一 `expectJobRegExpStr` 回退）、城市/薪资/工作年限过滤与不匹配策略、期望投递公司（`expectCompanies`，字符串数组）、活跃度判定（`jobNotActiveStrategy`、`markAsNotActiveSelectedTimeRange`）、职位来源（`jobSourceList`）、节流（`isSageTimeEnabled` / `sageTimeOpTimes` / `sageTimePauseMinute`）、屏蔽公司名（`blockCompanyNameRegExpStr`）、AI 职位筛选方式（`jobFilterMatchType`：`regex` / `ai`）与 Prompt（`jobFilterLlmPrompt`，仅 `ai` 且非空时启用）、无回复催单（`autoReminder` 子对象）以及配置版本（`configVersion`，当前为 `1`）。枚举型字段的数值含义 SHALL 引用 `sqlite-plugin/src/enums.ts` 的取值。系统 MUST 允许 `index.mjs` 以 `?? 默认值` 形式读取模板中未声明的键（如 `expectSalaryLow/High`、`expectWorkExpList` 等），这些键仅在 UI 写入后落盘，在此之前由代码默认值兜底，因此模板不是「全部可用配置」的完整清单。

薪资配置 SHALL 新增计薪方式白名单 `expectSalaryTypeList`（`SalaryType` 整数数组，默认 `[1]`）以及四组元薪资范围：

- 类型 `2` 元/月：`expectSalaryMonthYuanLow` / `expectSalaryMonthYuanHigh`
- 类型 `3` 元/周：`expectSalaryWeekYuanLow` / `expectSalaryWeekYuanHigh`
- 类型 `4` 元/天：`expectSalaryDayYuanLow` / `expectSalaryDayYuanHigh`
- 类型 `5` 元/时：`expectSalaryHourYuanLow` / `expectSalaryHourYuanHigh`

类型 `1` 继续使用 `expectSalaryCalculateWay` / `expectSalaryLow` / `expectSalaryHigh`。`expectSalaryTypeList` 缺失或不是合法数组时 MUST 按 `[1]` 兜底；显式空数组 MUST 视为无效配置，运行前 MUST 提示并终止，MUST NOT 静默地一个职位都不投。四组元范围缺失时 MUST 视为该类型不设薪资限制。

「薪资筛选已启用」SHALL 定义为**至少一个期望薪资范围非空**；只勾选计薪方式但所有范围都为空时，MUST NOT 因薪资拦截无法解析的薪酬。该口径用于决定 `面议` 等未知薪酬是放行还是跳过。

本次变更 MUST NOT 递增 `configVersion`，也 MUST NOT 新增依赖版本号的迁移；旧配置只靠上述缺省规则兼容。

#### Scenario: 旧版单一正则回退填充三分字段

- **WHEN** `boss.json` 仅填写了 `expectJobRegExpStr`，`expectJobName/Type/DescRegExpStr` 三者均为空
- **THEN** 系统用旧版单一正则回退填充职位名、类别、描述三个分字段

#### Scenario: 模板未声明的键由默认值兜底

- **WHEN** 自动开聊核心读取 `expectSalaryLow` 等模板中不存在的键
- **THEN** 系统以代码内的默认值兜底，不因键缺失而报错

#### Scenario: 只勾类型未填范围不算启用薪资筛选

- **WHEN** `expectSalaryTypeList` 为 `[1]`，所有五组期望范围都为空
- **THEN** 无法解析薪酬的职位 MUST 按「没有薪资筛选」处理，不被薪资拦截

#### Scenario: 填写任一范围即启用薪资筛选

- **WHEN** `expectSalaryTypeList` 为 `[1]`，且 `expectSalaryDayYuanLow` 为 `1000`
- **THEN** 无法解析薪酬的职位 MUST 在列表阶段跳过，且 MUST NOT 标记

#### Scenario: 旧配置缺少计薪方式白名单

- **WHEN** `boss.json` 没有 `expectSalaryTypeList`
- **THEN** 系统 MUST 按 `[1]`（月薪 K）处理
- **AND** 类型 `2`-`5` 的职位 MUST 按未勾选类型处理

#### Scenario: 显式空白名单阻止运行

- **WHEN** `boss.json.expectSalaryTypeList` 为 `[]`
- **THEN** 系统 MUST 在运行前弹出「至少选择一种计薪方式」提示并终止
- **AND** MUST NOT 启动职位浏览，MUST NOT 产生任何开聊或标记

#### Scenario: 计薪方式配置随保存落盘

- **WHEN** 用户在配置页勾选类型 `1` 与 `4`，并为类型 `4` 填写 `1000-1200元/天`
- **THEN** 保存后的 `boss.json` MUST 包含 `expectSalaryTypeList: [1, 4]` 与 `expectSalaryDayYuanLow: 1000`、`expectSalaryDayYuanHigh: 1200`

#### Scenario: 不递增配置版本

- **WHEN** 用户保存包含新薪资字段的配置
- **THEN** `configVersion` MUST 保持 `1`，MUST NOT 因本次字段新增而变化

#### Scenario: 节流暂停时长为零时关闭节流

- **WHEN** `sageTimePauseMinute` 被设为 `0`
- **THEN** 系统关闭「贤者时间」节流

#### Scenario: 期望投递公司从 boss.json 读取

- **WHEN** 自动开聊 worker 启动并读取筛选配置
- **THEN** 期望公司名单 MUST 来自 `boss.json.expectCompanies`
- **AND** MUST NOT 读取 `target-company-list.json`
