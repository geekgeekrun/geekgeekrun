> **2026-11-18 修正：BOSS 薪酬没有「面议」**。所有职位薪酬都属于五类双端区间；系统不提供面议/未知薪资的筛选、跳过或标记语义。以下涉及面议/无法解析薪资的历史描述已废弃。

## Why

BOSS 直聘上的兼职/实习岗位常用 `10000-15000元/月`、`1000-1200元/周`、`1000-1200元/天`、`100-500元/时` 标示薪酬，而现有 `parseSalary` 只认 `xx-xxK`/`xx-xxK·N薪`。这类岗位在列表阶段被当作「无结构化薪资」直接拉黑，配置页也只有「月薪 K / 年包」一套口径，既无法采集回显，也无法按计薪方式分别比较和筛选。

本变更在不破坏现有全职 K/月逻辑的前提下，把「薪酬表示类型」变成一等数据：采集时记录类型与原始文案，比较时按类型取对应期望区间，配置时允许用户勾选要投递的计薪方式，未勾选的类型按「不合适处理方式」处理。

## What Changes

### 1. 薪酬类型模型

- 新增 `SalaryType` 枚举：`1` = 月薪 K（`15-20K`、`15-20K·14薪`，兼容旧数据/空值）；`2` = 元/月（`10000-15000元/月`）；`3` = 元/周（`1000-1200元/周`）；`4` = 元/天（`1000-1200元/天`）；`5` = 元/时（`100-500元/时`，兼容「元/小时」）。
- `utils/parser.mjs` 的 `parseSalary` 扩展为同时返回 `{ low, high, month, type }`；只接受区间文案，支持全角/半角斜杠与空白；`1-2万`、单值、单边开放等无法归入五类区间的文案返回 `type: null`；BOSS 没有「面议」职位，这类异常文案不属于产品场景。
- `job_info` 新增 `salaryType` 与原始 `salaryDesc` 两列：前者用于比较与回显选择分支，后者保存页面原始薪酬文案。旧数据 `salaryType` 为 `null`，读取时若有 `salaryLow/High` 则按类型 `1` 处理。

### 2. 采集与回显

- 落库时由统一解析函数同时写入 `salaryType`、`salaryDesc`、`salaryLow/High/Month`。
- 岗位库、开聊记录、不合适记录、职位快照统一走一个 `formatJobSalary`：类型 1 输出 `xx-xxK`/`xx-xxK·N薪`，类型 2-5 输出 `xx-xx元/<单位>`，无法解析时回退原始 `salaryDesc`。

### 3. 比较与筛选

- 薪资匹配从「单一月薪/年包口径」改为「先判类型、再按该类型期望区间做闭区间相交」：
  - 已知类型未在用户勾选白名单内 → 薪资不合适；
  - 类型 1 继续支持月薪 K / 年包两种计算方式与现有 `·N薪` 折算；
  - 类型 2-5 各自独立期望区间，不跨单位换算；
  - 某类型已勾选但区间两侧都留空 → 该类型不设薪资限制。
- 解析不出薪酬（`type: null`）的职位不参与类型判定：若用户填写了任一期望薪资范围，则在列表阶段**直接跳过，不标记**；若一个期望薪资范围都没填，则视为没有薪资筛选，允许继续开聊。
- `regex` 模式保留类型门槛；`ai` 模式不做本地薪资拦截，把职位原始薪资文案与 Prompt 一起交给模型，由模型按自然语言判断。
- 已知类型不匹配继续复用 `expectSalaryNotMatchStrategy` 与 `strategyScopeOptionWhenMarkSalaryNotMatch`；解析不出薪酬的跳过不复用标记策略。

### 4. 配置

- `boss.json` 新增 `expectSalaryTypeList`（默认 `[1]`）与四组元区间：`expectSalaryMonthYuanLow/High`、`expectSalaryWeekYuanLow/High`、`expectSalaryDayYuanLow/High`、`expectSalaryHourYuanLow/High`；类型 1 继续使用 `expectSalaryCalculateWay`/`expectSalaryLow`/`expectSalaryHigh`。
- 配置页薪资区改为五组：每组一个复选框 + 该计薪方式的期望薪资范围；类型 1 保留「薪资筛选方式」。未勾选的组 MUST 置灰且不参与运行；一个都不勾选时表单校验报错、不能保存或开始运行；默认勾选类型 1。
- 删除「仅支持按月计算薪资的职位；非按月计算薪资职位……将直接跳过」与「暂不支持按日计算薪资的实习类职位」两处文案。
- 工作经验「在校生」不再置灰；同步移除加载时的删除逻辑与 Prompt→正则的可选值过滤。
- 本次不递增 `boss.json.configVersion`；旧配置缺少新键时按 `[1]` 与空区间兜底。

### 5. 筛选条件描述与解读

- AI 筛选 Prompt 构建器与「解读当前筛选条件」的字段白名单纳入新字段，避免 Prompt 只描述月薪 K 而漏掉已勾选的计薪方式。
- Prompt→正则生成器同步支持 `expectSalaryTypeList` 与四组元区间，并把新字段纳入「显式重置」集合；自然语言里的“日薪 200 以上”“时薪 50-80”会生成对应字段。
- Prompt 生成向导同步增加五类计薪方式勾选与各自期望范围，生成的 Prompt 明确写出允许的计薪方式与未勾选类型不投递。

## Capabilities

### New Capabilities

（无——本变更扩展现有薪酬筛选能力，不引入新的独立能力域。）

### Modified Capabilities

- `auto-chat-core`: 薪资匹配从单一口径扩展为多计薪方式；列表预筛、AI 模式硬门槛、详情六维判定与标记策略统一使用 `SalaryType`。
- `data-persistence`: `job_info` 新增 `salaryType`/`salaryDesc` 列与对应迁移；依赖 `job_info` 的 `V*` 视图重建并暴露新列。
- `configuration`: `boss.json` 新增 `expectSalaryTypeList` 与四组元薪资范围，明确缺省兼容与不递增 `configVersion`。
- `filter-authoring`: AI Prompt 构建器、筛选条件解读、Prompt→正则生成器与 Prompt 向导统一覆盖五类计薪方式与各自范围。
- `desktop-app`: 配置页五组计薪方式勾选/置灰/校验，以及岗位库、开聊记录、不合适记录、职位快照按类型回显。

## Impact

- **utils / sqlite-plugin / daemon**：`utils/parser.mjs` 与 `d.mts`；`sqlite-plugin` 与 `daemon` 的枚举、`JobInfo` 实体、`V*` 视图类型、迁移与新列；落库函数 `saveJobInfoFromRecommendPage`。
- **geek-auto-start-chat-with-boss**：`salary-filter.mjs`（比较口径）、`filter-evaluator.mjs`、`job-prefilter.mjs`、`index.mjs`（列表/详情/AI 模式）、`filter-condition-snapshot.mjs`、`filter-rule-generator.mjs`、`filter-prompt-builder.mjs`、默认配置模板。
- **ui**：职位筛选配置页、`NotSuitStrategyCard`、`PromptWizardDialog`/`PromptAuthoringPanel`、`JobLibrary`/`StartChatRecord`/`MarkAsNotSuitRecord`/`JobInfoSnapshot`、`buildBossConfigFromPayload` 与 `FILTER_RULE_FIELD_KEYS`。
- **mock / 测试**：`mock-boss-site` 的预览契约覆盖日/周/时/元月判定；`jobs.json` 不加入合成的「示例公司」岗位，需要时从真实数据库随机抽取真实职位。新增真实样例只替换职位/招聘者/公司/地址 id 为 `mock-*`、招聘者姓名统一为「招聘者」；**职位描述原样保留、经纬度保留**，公司名/地址/职位名也保留。原有 50 条的历史快照在三个运行时库中只能匹配到 1 条，其余 49 条已用三个库的完整职位重填（保持 30 前端 + 20 其他），并保留指定 12 条，共 62 条。格式解析与筛选由单测、配置页 E2E 覆盖。`salary-filter.test.mjs`、`filter-evaluator.test.mjs`、`filter-rule-generator.test.mjs`、`filter-condition-snapshot.test.mjs`、配置页 E2E。
- **兼容性**：旧 `boss.json` 缺省按 `[1]`；旧 `job_info` 行 `salaryType=null` 按类型 1 读取；`configVersion` 保持 `1`。
