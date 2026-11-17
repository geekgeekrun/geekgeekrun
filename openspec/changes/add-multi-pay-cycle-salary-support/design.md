## Context

当前薪酬链路是单一口径：`utils/parser.mjs` 的 `parseSalary` 只认 `xx-xxK`/`·N薪`，解析结果落到 `job_info.salaryLow/High/Month`；`salary-filter.mjs` 只支持月薪 K / 年包两种 `SalaryCalculateWay`；配置页也只有一组薪资上下限。列表阶段对解析不出 K 的职位直接 `blockJobNotSuit.add`（`index.mjs` 约 1172-1182 行），所以 `元/月`、`元/周`、`元/天`、`元/时` 的职位根本进不了详情。详情阶段 `evaluateJobForRegexFilters` 与 AI 模式共享同一套薪资判定，但 AI 模式刻意跳过本地薪资预筛。

约束：`job_info` 的 `V*` 视图是 SQLite `CREATE VIEW ... SELECT job_info.*` 在创建时展开列的，底层加列不会自动出现在旧视图里；`boss.json` 的写入还要经过 `buildBossConfigFromPayload` 的字段白名单；配置页与 worker 分别读同一份 `boss.json`，缺省值必须两边一致。

## Goals / Non-Goals

**Goals:**

- 五种计薪方式（K/月、元/月、元/周、元/天、元/时）从页面文案到入库、比较、筛选、回显全链路打通。
- 配置页按计薪方式分别设范围，未勾选的类型不投递，行为与现有「不合适处理方式」一致。
- 旧 `boss.json`、旧 `job_info` 行、旧测试夹具都能平滑过渡。

**Non-Goals:**

- 不做跨单位换算（日薪↔月薪、时薪↔日薪），不引入「每月工作日/每天工时」假设。
- 不解析 `1-2万`、`面议` 等五类之外的格式；本次只保证原文回显。
- 不扩展 Prompt→正则生成器与 Prompt 向导；不新增「允许薪资面议」选项。
- 不改变 `configVersion`，不新增版本迁移。
- 不把「兼职/实习」作为独立职位性质字段采集；类型完全由页面薪酬文案决定。
- 不新增「列表全量采集」入口；沿用现有 `saveJobInfoFromRecommendPage` 的落库时机（详情/开聊/标记时），因此岗位库看到的仍是被流程处理过的职位，而不是列表里的每一条。

## Decisions

### D1：新增 `SalaryType`，不复用 `SalaryCalculateWay`

`SalaryCalculateWay` 已表示「月薪 K vs 年包」，语义是**比较口径**；新的类型表示**页面薪酬的计时单位**。复用会让「年包」与「元/月」两个维度纠缠。新增：

```ts
enum SalaryType {
  MONTH_K = 1,
  MONTH_YUAN = 2,
  WEEK_YUAN = 3,
  DAY_YUAN = 4,
  HOUR_YUAN = 5
}
```

`job_info.salaryType` 可空；历史行 `null` 且 `salaryLow/High` 有值时按 `1` 读取。空值不再表示「类型 1」的数据库默认值，避免把「面议」误标成月薪 K。

**备选**：在 `SalaryCalculateWay` 上加 3/4/5。放弃，因为年包与计时单位是正交的，且会让已有 `calculateWay === 2` 的代码分支全部需要重新解释。

### D2：解析只接受区间文案

在 `utils/parser.mjs` 保持单一事实来源，`parseSalary` 返回 `{ low, high, month, type }`：

1. 先匹配带单位的 `元/时`、`元/小时`、`元/天`、`元/周`、`元/月`（允许全角 `／`、数字与单位间空白）；
2. 再匹配 `K`/`k`；
3. 数字部分**只接受 `1000-1200` 这种双端区间**；单值、`以上/以下` 等不识别，返回 `type: null`；
4. `month` 只在 K 格式里解析 `·N薪`；
5. 无匹配返回 `type: null`，不猜测。

BOSS 当前的薪酬文案都是范围，删掉单值/开放区间可以少两条歧义分支；`sqlite-plugin`/`daemon` 的 re-export 路径不变。

**备选**：为每种类型写独立 parser。放弃，五种格式只差单位，统一正则更不容易漂移。

### D3：同时保存原始 `salaryDesc`

只存类型+数值无法回显「面议」、`1-2万` 或未来新格式；`job_info_change_log` 虽然保留原始 JSON，但岗位库/开聊记录/不合适记录直接查 `job_info`，拿不到原文。新增 `salaryDesc` 可空文本列，落库时原样保存。

**代价**：多一列、迁移多一步；**收益**：回显不依赖解析成功，且以后扩展格式不需要再迁移。

### D4：比较顺序固定为「类型门槛 → 类型内区间」

`isSalarySuit` 的新口径：

1. `jobSalary.type` 是已知类型且不在 `expectSalaryTypeList` → 不匹配；
2. `jobSalary.type` 为 `null`（面议/无法解析）**不参与类型门槛**：只有用户填写了任一期望薪资范围时，才按「无法解析薪资」处理并**直接跳过、不标记**；一个范围都没填时视为没有薪资筛选，允许继续开聊；
3. 类型 `1` → 走现有 `calculateWay` 逻辑（月薪 K / 年包，`·N薪` 折算）；
4. 类型 `2`-`5` → 用该类型的 `expectSalary*YuanLow/High` 做闭区间相交；
5. 该类型两侧都未配置 → 不设限，直接匹配。

保留下述既有语义：闭区间、单侧留空不设限、`0`/非数字/负数视为未配置、上下限填反按区间处理。类型 `2`-`5` 的 `month` 不参与计算。

**备选**：把所有类型折算成月薪再比较。放弃，因为日/周/时的折算依赖工作日与工时假设，用户没有提供这些参数，误判成本高。

### D5：配置用扁平字段，不用嵌套对象

沿用 `boss.json` 现有扁平风格，新增：

```
expectSalaryTypeList: [1]
expectSalaryMonthYuanLow/High
expectSalaryWeekYuanLow/High
expectSalaryDayYuanLow/High
expectSalaryHourYuanLow/High
```

理由：`buildBossConfigFromPayload`、`filter-condition-snapshot`、`FILTER_RULE_FIELD_KEYS` 都是按扁平键白名单工作的；引入嵌套对象要么改整套白名单机制，要么在快照里做一次展开，收益不大。

缺省规则：键缺失或非法 → `[1]`；显式 `[]` → 运行前报错并终止。`[1]` 保证旧配置行为不变（旧行为本来也只投 K/月）。不递增 `configVersion`。

### D6：配置页五组，复选框控制整组可用性

薪资区改为五组，每组「复选框 + 该类型范围」；类型 `1` 的组内额外保留「薪资筛选方式」。五组内容限制在约 `400px` 宽；类型 `1` 的筛选方式独占一行放在复选框下方，范围输入框在其下一行，占位用「不限」、中间用 `-` 分隔并等分剩余宽度；类型 `1` 的后缀单位显示「千元/万元」。年包换算表在 `el-checkbox-group` 内会继承 Element Plus 的 `font-size: 0`，容器需显式 `font-size: 12px`，表格用 `flex-1` 等分宽度，否则会塌陷成细线。取消勾选时整组输入 `disabled`，但 `v-model` 值保留；重新勾选即恢复。表单规则挂在 `expectSalaryTypeList` 上，校验「至少一项」，并滚动到薪资区。

默认 `expectSalaryTypeList: [1]`；从 `boss.json` 读取时，只有 `undefined`/`null`/非数组才回落 `[1]`，显式 `[]` 保留为空数组以便校验报错。保存与运行都复用 `formRef.validate()`，因此「一个都不选」在保存时也会被拦住——与现有表单行为一致，不需要为运行单独开一条校验分支。

元/月、元/周、元/天、元/时的输入步长用 `1`；月薪 K 保持 `0.25`。

### D7：运行时的类型门槛只在正则模式；未知薪酬单独处理

`salary-not-match` 的处置继续走 `notSuitConditionHandleMap.salary`：

- 正则模式：在 `updateJobListData` 里逐职位解析类型；
  - **已知类型不在白名单**：按 `expectSalaryNotMatchStrategy` 处理（`NO_OP` 立即 block；本地标记走本地标记；BOSS 标记进详情）。
  - **类型未知**：不参与类型门槛。若 `isAnySalaryRangeConfigured` 为真，直接 `blockJobNotSuit` 跳过，且**不执行任何标记**；若一个期望范围都没填，则不拦，允许继续开聊。
- AI 模式：不做任何本地薪资拦截，所有职位都交给模型；模型拿原始 `salaryDesc` 与 Prompt 判断。
- 详情阶段：`evaluateJobForRegexFilters` 仍做完整六维判定；`SALARY_UNPARSABLE` 映射到 `salaryUnparsable` 条件，策略固定 `NO_OP`，保证只跳过、不标记。

这替换了旧代码「解析不出 K 就无条件 block」的暗规则，也避免把「面议」误当成某个已知类型标记。

**风险点**：BOSS 标记需要详情页；列表阶段不能直接点「不合适」。已知类型不在白名单且策略为 BOSS 标记、作用域 ALL_JOB 时，仍需 `getTempTargetJobIndexToCheckDetail` 的候选分支；类型未知不走这条路径。

### D8：AI 模式完全交给 Prompt

AI 模式的既有约定是「AI 全权判定」。本次不再把类型白名单做成本地硬门槛，而是把职位的原始 `salaryDesc` 与用户 Prompt 一起交给模型，由模型按自然语言判断。`filter-prompt-builder` 仍会把 `expectSalaryTypeList` 与各类型范围写进生成的 Prompt，作为模型的判断依据；但运行时不在本地拦截任何薪资。

**备选**：AI 模式也本地执行类型门槛。放弃，这与用户「AI 自己比较」的预期冲突，也会让未勾选类型的职位根本没机会被模型看到。

### D9：Prompt→正则与 Prompt 向导同步扩展

`filter-rule-generator.mjs` 的既有不变式是「生成结果包含完整字段集合，应用时显式重置缺失项」。本次把新字段纳入这套机制：

- 新字段加入 `FILTER_RULE_FIELD_KEYS` / `RULE_FIELD_DEFAULTS`，生成结果始终包含 `expectSalaryTypeList` 与四组元区间；
- 系统提示词与示例教模型把“日薪 200 以上”“时薪 50-80”写成对应类型与范围；
- 预览表按计薪方式分组展示，单位随类型变；
- `PromptWizardDialog` 增加五类勾选与范围，生成的 Prompt 明确写出允许的计薪方式与未勾选类型不投递。

这意味着应用一次生成结果会重置用户手填的计薪方式——这是生成器的既有语义，用户确认后才会应用。

### D10：在校生只放开 UI，不改变运行时合并口径

`index.mjs` 会把「应届生/在校生」合并成「在校/应届」，这是为了对齐 BOSS 列表的 `jobExperience` 文案。本次只移除配置页的 `disabled`、加载时的 `s.delete('在校生')`，以及 `filter-rule-generator` 的 code 108 过滤；运行时合并逻辑保留。若用户选择「在校生」，实际匹配的仍是「在校/应届」——这是 BOSS 页面枚举的既有口径，不在本次改变。

### D11：加列必须重建视图

迁移顺序固定：`DROP VIEW IF EXISTS` 全部 `V*` → `ALTER TABLE job_info ADD COLUMN salaryType` → `ADD COLUMN salaryDesc` → 从 `V*` 实体的 `expression` 重建视图。同步更新 `daemon/src/entities/*` 与 `sqlite-plugin/src/entity/*` 的字段类型，避免 UI 的类型导入缺字段。

### D12：统一回显函数

新增 `formatJobSalary({ salaryType, salaryLow, salaryHigh, salaryMonth, salaryDesc })`（放 `utils`，与 parser 同包），四种页面复用：岗位库、开聊记录、不合适记录、职位快照。规则：

- 类型 `1` 或 `null` 且有双端数值 → `xx-xxK` + `·N薪`；
- 类型 `2`-`5` 且有双端数值 → `xx-xx元/月|周|天|时`；
- 数值不完整或类型未知 → 原文 `salaryDesc`，没有原文则空串。

## Risks / Trade-offs

- **「面议」职位的行为取决于是否填了范围**：填了任一期望范围才跳过，且只跳过、不标记；一个范围都没填时允许开聊。缓解：在配置页薪资区与规则说明里写清楚「有期望范围才会过滤无法解析的薪酬」。
- **AI 模式完全依赖 Prompt**：模型可能放过不合适的日/周/时薪。缓解：`filter-prompt-builder` 与向导都把计薪方式与范围写进 Prompt；用户也能在 Prompt 里明确写“只要日薪”。
- **旧测试断言会红**：`salary-filter.test.mjs` 明确断言 `300-500元/天` 解析为空且不拦截；语义变化后必须改为「类型 4，按类型 4 区间比较」；单值/开放区间用例要删除。
- **BOSS 列表阶段标记的复杂度**：已知类型不在白名单且策略为 BOSS 标记时仍需进详情；类型未知则永远只跳过。缓解：复用现有城市/经验/薪资的候选分支结构，并为三种策略各写一条单测/预览用例。
- **Prompt→正则重置新字段**：生成结果现在包含新字段，应用后会重置用户手填的计薪方式。缓解：这是生成器既有语义，且必须经用户确认才应用；预览明确展示将被重置的值。
- **mock jobs.json 不加入合成示例**：合成的「示例公司（xxx）」岗位会出现在「测试筛选条件 / 模拟运行」页面；需要真实样例时，从数据库随机抽取真实职位写入 `jobs.json`。脱敏规则是：职位/招聘者/公司/地址 id 换 `mock-*`、招聘者姓名统一「招聘者」；**职位描述原样保留、经纬度保留**，公司名/地址/职位名也保留。原有 50 条的历史快照在三个运行时库中只能匹配 1 条，其余 49 条已用三个库的完整职位重填（30 前端 + 20 其他），并保留指定 12 条。`job-source.mjs` 与 `generate-initial-jobs.mjs` 同步取消描述脱敏与经纬度丢弃。mock 页面读库失败或没有可用职位时，`auto` 回退 `jobs.json`；`MOCK_JOBS_MIN_COUNT` 默认 1（只要有职位就用库），调高后才按最小条数回退，`db` 模式则在低于下限时直接报错。新格式的解析与筛选仍由单元测试、预览契约和配置页 E2E 覆盖。
- **Windows 专项未验证**：本变更主要是纯逻辑与 UI，不涉及进程树清理；但 BOSS 标记路径仍依赖真实页面，Windows 上未实跑前不能宣称完成。

## Migration Plan

1. 加枚举与 parser（纯函数，先跑单测）。
2. 加 `job_info.salaryType`/`salaryDesc` 迁移与视图重建；更新实体类型；更新落库函数。
3. 改 `salary-filter.mjs` 与 `filter-evaluator.mjs`，跑旧测试并更新预期变化。
4. 改 `index.mjs` 列表/详情/AI 模式与快照；改 `job-prefilter`/mock 预览。
5. 改配置页、默认模板、`buildBossConfigFromPayload`、`FILTER_RULE_FIELD_KEYS`（加新字段）、Prompt 构建器/解读白名单、Prompt→正则生成器与 Prompt 向导。
6. 改四处回显与统一 formatter。
7. 补 mock 数据、单测、配置页 E2E；跑 `verify:modules`、`verify:worker-clean`、`typecheck-ratchet`、`test:coverage`、`build`。

回滚：代码回退即可；新增列可空，旧代码不会读它们；`boss.json` 新字段对旧代码是未知键，会被忽略。数据库迁移的 `down()` 保持空实现，与既有约定一致。

## Open Questions

- 元/月、元/周、元/天、元/时是否需要支持小数（如 `12.5元/时`）？实现上 parser 会保留小数，UI 步长先用 `1`；若实际岗位大量出现小数，再调步长。
- `1-2万` 这类文案是否常见到需要专门支持？本次只保留原文回显。
- 单值/开放区间已确认 BOSS 不存在，本次删除；如果以后出现，再单独加回。
