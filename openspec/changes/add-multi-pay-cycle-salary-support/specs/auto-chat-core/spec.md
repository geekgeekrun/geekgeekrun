## ADDED Requirements

### Requirement: 薪酬计薪方式模型与比较口径

系统 SHALL 用 `SalaryType` 区分职位页面薪酬文案的计薪方式：`1` = 月薪 K（`15-20K`、`15-20K·14薪`）；`2` = 元/月（`10000-15000元/月`）；`3` = 元/周（`1000-1200元/周`）；`4` = 元/天（`1000-1200元/天`）；`5` = 元/时（`100-500元/时`，兼容「元/小时」）。数据库中没有 `salaryType` 的历史行，若存在可用的 `salaryLow`/`salaryHigh`，读取时 SHALL 按类型 `1` 处理；页面文案无法归入五类时 MUST 返回类型未知，MUST NOT 猜测成某个已支持类型。

薪酬解析 SHALL 同时返回数值区间、发薪月数与计薪类型：类型 `1` 解析 `xx-xxK` 与 `·N薪`；类型 `2`-`5` 解析 `xx-xx元/<单位>`。解析 MUST 只接受双端区间；单值（`200元/天`）、单边开放（`100元/时以上`）MUST 返回类型未知。`元/小时` 与 `元/时` 等价；全角/半角斜杠、数字与单位之间的空白 SHALL 被容忍。`面议`、`1-2万` 等不在五类区间内的文案 MUST 返回类型未知。

职位薪资是否匹配 SHALL 按以下顺序判定：

- 已知类型不在 `expectSalaryTypeList` 内 MUST 判为薪资不合适；
- 类型未知 MUST NOT 参与类型白名单判定。若用户填写了任一期望薪资范围，类型未知的职位 MUST 在列表阶段直接跳过，且 MUST NOT 执行任何标记；若用户一个期望薪资范围都没填，类型未知的职位 MUST 视为没有薪资筛选，允许继续开聊；
- 类型 `1` SHALL 继续按 `expectSalaryCalculateWay` 以月薪 K 或年包口径比较，年包口径按 `月薪 × 薪数 ÷ 10` 折算，缺 `salaryMonth` 时按 `12` 个月计算；
- 类型 `2`-`5` SHALL 分别使用该类型的期望上下限做闭区间相交比较，MUST NOT 跨单位换算；
- 某类型已在白名单内但该类型两侧期望值都未配置时，MUST 视为该类型不设薪资限制。

已知类型不在白名单与类型内区间不匹配 MUST 都归入薪资维度不合适，并复用 `expectSalaryNotMatchStrategy` 与 `strategyScopeOptionWhenMarkSalaryNotMatch`；类型未知的跳过 MUST NOT 复用标记策略，也 MUST NOT 新增标记原因枚举。

#### Scenario: 五种计薪方式分别解析

- **WHEN** 页面薪酬文案分别为 `15-20K·14薪`、`10000-15000元/月`、`1000-1200元/周`、`1000-1200元/天`、`100-500元/时`
- **THEN** 解析结果的类型 MUST 分别为 `1`、`2`、`3`、`4`、`5`，数值区间 MUST 与文案一致
- **AND** 只有类型 `1` 的解析结果 MAY 带 `month`

#### Scenario: 单值与单边开放不识别

- **WHEN** 页面薪酬文案为 `200元/天` 或 `100元/时以上`
- **THEN** 解析结果的类型 MUST 为未知
- **AND** 系统 MUST NOT 把它当作类型 `4` 或 `5`

#### Scenario: 类型未知不猜测

- **WHEN** 页面薪酬文案为 `面议` 或 `1-2万`
- **THEN** 解析结果的类型 MUST 为未知
- **AND** 系统 MUST NOT 把它当作类型 `1` 或任何其它已支持类型

#### Scenario: 类型未知且没有期望范围时放行

- **WHEN** 职位薪酬为 `面议`，且五组期望薪资范围都为空
- **THEN** 系统 MUST NOT 因薪资登记不合适
- **AND** 该职位 SHOULD 继续进入开聊判断

#### Scenario: 类型未知且填写了期望范围时只跳过

- **WHEN** 职位薪酬为 `面议`，且至少填写了一个期望薪资范围
- **THEN** 系统 MUST 在列表阶段将该职位加入 `blockJobNotSuit`
- **AND** MUST NOT 在该职位上执行 BOSS 标记或本地标记

#### Scenario: 未勾选的计薪方式不通过

- **WHEN** `expectSalaryTypeList` 为 `[1]`，职位薪酬为 `300-500元/天`
- **THEN** 系统 MUST 判为薪资不合适
- **AND** 该职位 MUST 按 `expectSalaryNotMatchStrategy` 处理

#### Scenario: 已勾选类型按各自区间比较

- **WHEN** `expectSalaryTypeList` 为 `[1, 4]`，类型 `4` 的期望区间为 `1000-1200元/天`
- **AND** 职位薪酬为 `1000-1200元/天`
- **THEN** 系统 MUST 判为薪资匹配

#### Scenario: 已勾选但未填区间表示该类型不设限

- **WHEN** `expectSalaryTypeList` 包含类型 `4`，但类型 `4` 的下限与上限都为空
- **THEN** 任意合法的 `元/天` 职位 MUST 视为薪资匹配

#### Scenario: 历史行按类型 1 读取

- **WHEN** 数据库中的历史职位行 `salaryType` 为 `null`，但 `salaryLow=20`、`salaryHigh=35`
- **THEN** 读取时 SHALL 按类型 `1` 处理

#### Scenario: 年包区间按发薪月数折算

- **WHEN** 职位薪酬为 `10-20K·13薪`（13-26 万/年），`expectSalaryCalculateWay=2`，期望总包为 `26-30 万`
- **THEN** 26 万端点 MUST 匹配
- **AND** 期望下限定为 27 万时 MUST 不匹配

#### Scenario: 多个计薪方式同时勾选

- **WHEN** `expectSalaryTypeList` 为 `[2, 4]`，元/月与元/天各自填写了范围
- **THEN** 系统 MUST 分别用各自类型的区间比较，MUST NOT 跨单位换算
- **AND** 任一已勾选类型命中时该职位 MAY 进入后续判定

#### Scenario: 薪资区间外的职位不匹配

- **WHEN** 职位薪酬为 `10-15K`，期望月薪范围为 `20-35K`
- **THEN** 系统 MUST 判为薪资不匹配

#### Scenario: 薪资与城市、职位名同时匹配

- **WHEN** 职位同时满足薪资区间、期望城市与职位名称正则
- **THEN** 系统才 SHOULD 开聊；任一维度不满足时 MUST NOT 开聊

### Requirement: 列表阶段按计薪方式硬过滤

系统 SHALL 在每次刷新职位列表数据后，对**已知计薪类型**的职位先判白名单，再决定是否进入详情或开聊。未勾选计薪方式的已知类型职位 MUST NOT 开聊；当薪资不匹配策略为 `NO_OP` 时 MUST 在列表阶段加入 `blockJobNotSuit` 并跳过，当策略为 BOSS/本地标记时 MUST 按该策略处理。

类型未知的职位 MUST NOT 参与白名单判定：若用户填写了任一期望薪资范围，MUST 在列表阶段直接 `blockJobNotSuit` 并跳过，MUST NOT 执行任何标记；若一个期望范围都没填，MUST 放行。

该硬过滤只在 `regex` 模式下生效。`ai` 模式 MUST NOT 在本地拦截任何薪资；所有职位连同原始 `salaryDesc` 一起交给模型，由模型按 Prompt 判断。

#### Scenario: 未勾选类型在列表阶段跳过

- **WHEN** `expectSalaryTypeList` 为 `[1]`、薪资不匹配策略为 `NO_OP`，列表中出现 `200元/天` 的职位
- **THEN** 系统 MUST 将该职位加入 `blockJobNotSuit`，MUST NOT 进入详情或开聊

#### Scenario: 未勾选类型按标记策略处理

- **WHEN** `expectSalaryTypeList` 为 `[1]`、薪资不匹配策略为 `MARK_AS_NOT_SUIT_ON_LOCAL`，列表中出现 `200元/天` 的职位
- **THEN** 系统 MUST 按本地标记策略记录该职位，MUST NOT 开聊

#### Scenario: AI 模式把薪资交给模型

- **WHEN** `jobFilterMatchType === 'ai'`，`expectSalaryTypeList` 为 `[1]`，列表中出现 `1000-1200元/天` 的职位
- **THEN** 系统 MUST 把该职位连同 `salaryDesc` 一起送给模型
- **AND** MUST NOT 在本地按类型白名单拦截

#### Scenario: 类型未知且填写了范围时只跳过

- **WHEN** 列表中某职位的 `salaryDesc` 为 `面议`，且至少填写了一个期望薪资范围
- **THEN** 系统 MUST 将该职位加入 `blockJobNotSuit`
- **AND** MUST NOT 执行 BOSS 标记或本地标记

#### Scenario: 类型未知且没有范围时放行

- **WHEN** 列表中某职位的 `salaryDesc` 为 `面议`，且五组期望范围都为空
- **THEN** 系统 MUST NOT 因薪资拦截该职位
- **AND** 该职位 SHALL 继续进入后续判定

#### Scenario: 类型在白名单内仍进入后续判定

- **WHEN** `expectSalaryTypeList` 为 `[1, 4]`，职位薪酬为 `1000-1200元/天`
- **THEN** 系统 MUST 允许该职位进入详情或 AI 判定，MUST NOT 因类型门槛直接拉黑

### Requirement: 工作经验文案匹配

`expectWorkExpList` 的匹配 SHALL 使用统一规则：配置为「在校生」时匹配页面文案 `x天/周 x个月`（如 `4天/周 3个月`），配置为「应届生」时匹配 `在校/应届`；其它配置项 MUST 按页面文案精确匹配。该规则 MUST 同时用于列表候选、详情六维判定与 mock 预览，MUST NOT 把「在校生」和「应届生」都归一到 `在校/应届`。

#### Scenario: 在校生匹配实习排班

- **WHEN** `expectWorkExpList` 包含「在校生」，职位经验文案为 `4天/周 3个月`
- **THEN** 工作经验维度 MUST 匹配
- **AND** 不能因文案不是字面「在校生」而判定不合适

#### Scenario: 应届生匹配合并文案

- **WHEN** `expectWorkExpList` 包含「应届生」，职位经验文案为 `在校/应届`
- **THEN** 工作经验维度 MUST 匹配
- **AND** `4天/周 3个月` MUST NOT 因「应届生」而匹配

#### Scenario: 其它经验按字面匹配

- **WHEN** `expectWorkExpList` 包含 `3-5年`，职位经验文案为 `5-10年`
- **THEN** 工作经验维度 MUST 判为不匹配
- **AND** 只有 `3-5年` 等相同文案才匹配

## MODIFIED Requirements

### Requirement: 职位列表级预筛

系统 SHALL 在每次刷新职位列表数据后立即做列表级预筛，凡能在列表淘汰的职位 MUST 加入 `blockJobNotSuit` 而不进入详情。薪资维度 MUST 先按 `parseSalary` 的计薪类型与 `expectSalaryTypeList` 判定：已知类型不在白名单的职位 MUST NOT 开聊，并按薪资不匹配策略跳过或标记；类型未知的职位 MUST NOT 参与类型白名单——若至少填写了一个期望薪资范围，MUST 直接加入 `blockJobNotSuit` 跳过且不标记；若一个范围都没填，MUST 放行。当城市/经验/薪资任一维度策略为 `NO_OP` 且该维度启用时，城市不在 `expectCityList` 的职位 MUST 被提前拉黑。当 `jobFilterLlmPrompt` 非空时，本条预筛中的薪资部分 MUST NOT 执行——薪资改由 AI 判定负责；城市/经验预筛也仍保持原有 AI 模式约定。

**按城市提前拉黑的前提，是用户确实配置了城市清单**——无论触发它的是城市、经验还是薪资哪一个维度。`expectCityList` 为空时 MUST NOT 执行该动作：空清单下「城市不在清单内」对每个职位都成立，等于无条件拉黑整页，而用户并没有表达过任何城市偏好。

该约束不是边角情形：模板中 `expectCityList` 默认为空、薪资不匹配策略默认为 `NO_OP`，因此「只配置了薪资下限、未配置城市」是**默认可达**的组合。缺少该约束时其表现为一轮下来一个职位都投不出去，且与「当前筛选条件下确实没有职位」无法区分。

#### Scenario: 未勾选计薪方式的职位被预淘汰

- **WHEN** 列表中某职位的薪酬解析为 `元/天`，而 `expectSalaryTypeList` 只包含 `1`
- **THEN** 系统 MUST 按薪资不匹配策略处理该职位；策略为 `NO_OP` 时 MUST 将其 `encryptJobId` 加入 `blockJobNotSuit`，不再进入详情

#### Scenario: 无结构化薪资的职位被预淘汰

- **WHEN** 列表中某职位的 `salaryDesc` 为 `面议`，且至少填写了一个期望薪资范围
- **THEN** 系统 MUST 将该职位加入 `blockJobNotSuit`，不再进入详情
- **AND** MUST NOT 执行任何标记

#### Scenario: 没有期望范围时无结构化薪资的职位放行

- **WHEN** 列表中某职位的 `salaryDesc` 为 `面议`，且五组期望范围都为空
- **THEN** 系统 MUST NOT 因薪资把该职位加入 `blockJobNotSuit`
- **AND** 该职位 SHALL 继续进入后续判定

#### Scenario: 已勾选类型不因旧解析失败被拉黑

- **WHEN** 列表中某职位薪酬为 `1000-1200元/天`，而 `expectSalaryTypeList` 包含 `4`
- **THEN** 系统 MUST NOT 因「旧解析只认 K」而拉黑该职位

#### Scenario: NO_OP 策略下城市不符预淘汰

- **WHEN** 城市维度策略为 `NO_OP`、`expectCityList` 非空，且列表职位城市不在 `expectCityList`
- **THEN** 系统将该职位加入 `blockJobNotSuit` 直接跳过

#### Scenario: 未配置城市时不按城市预淘汰

- **WHEN** `expectCityList` 为空，而薪资或经验维度启用且其策略为 `NO_OP`
- **THEN** 系统 MUST NOT 因城市不符而拉黑任何职位，列表中的职位 SHALL 照常进入后续判定

#### Scenario: 未勾选类型按 BOSS 标记策略处理

- **WHEN** `expectSalaryTypeList` 为 `[1]`、薪资不匹配策略为 BOSS 标记，列表中出现已知的元/天职位
- **THEN** 系统 MUST 按 BOSS 标记策略处理该职位，MUST NOT 直接开聊

### Requirement: Prompt 驱动的 AI 职位筛选

当 `boss.json.jobFilterMatchType === 'ai'` 且 `jobFilterLlmPrompt` 非空时，系统 SHALL 以该 Prompt 与配置的大语言模型判定职位，MUST NOT 同时套用本地城市/经验/薪资预筛或职位详情正则；切回 `regex` 即恢复原有规则。**AI 模式不做任何本地薪资拦截**：职位原始 `salaryDesc` 与 Prompt 一起交给模型，由模型按自然语言判断是否投递。启动前系统 SHALL 校验 `llm.json` 至少有一条可用配置，没有时 MUST 引导用户打开大语言模型配置助手，用户仍未配置则 MUST 以 `LLM_UNAVAILABLE` 终止。

列表阶段 SHALL 把当前列表职位（公司、职位名称、经验、学历、薪资、工作地）交给模型，模型返回 `match` / `mismatch` / `unknown` 三态；`unknown` MUST 跳过、不进入详情、不标记。`mismatch` SHALL 携带原因类别（company/experience/education/salary/city/other）与 `shouldMarkNotSuit`：仅当 Prompt 要求标记且该原因对应策略为 BOSS/本地标记时，系统才进入详情执行标记；否则直接跳过。

详情阶段 SHALL 把职位名称、类型、描述、BOSS 活跃度（并附公司/经验/学历/薪资/工作地）交给模型；`match` 才开聊，`mismatch` 且 Prompt 要求标记时按 `jobNotActiveStrategy`（活跃度原因）或 `jobNotMatchStrategy`（其余原因）执行，`unknown` MUST 跳过。

模型调用失败 SHALL 重试 2 次；仍失败 MUST 弹窗告知用户并以 `LLM_UNAVAILABLE` 终止任务，MUST NOT 静默放行或降级为「全部符合」。

#### Scenario: 切回字符串/正则匹配

- **WHEN** `jobFilterMatchType` 为 `regex`（即使 Prompt 仍有内容）
- **THEN** 系统 MUST 使用传统正则/城市/薪资/经验条件，MUST NOT 调用大模型

#### Scenario: AI 模式缺少 Prompt

- **WHEN** `jobFilterMatchType === 'ai'` 但 `jobFilterLlmPrompt` 为空
- **THEN** 系统 MUST 阻止启动并提示用户填写 Prompt 或切回字符串/正则匹配

#### Scenario: 列表与详情都通过

- **WHEN** 列表阶段模型返回 `match`，详情阶段也返回 `match`
- **THEN** 系统进入开聊流程，MUST NOT 因旧正则/城市/薪资范围条件再拦截

#### Scenario: AI 模式把原始薪资文案交给模型

- **WHEN** AI 模式下职位薪酬为 `1000-1200元/天` 或 `面议`
- **THEN** 系统 MUST 把该职位连同 `salaryDesc` 一起送给模型
- **AND** MUST NOT 在本地按类型白名单或薪资范围拦截

#### Scenario: AI 模式把五种薪资与面议交给模型

- **WHEN** AI 模式列表同时包含 K、元/月、元/周、元/天、元/时与面议职位
- **THEN** 系统 MUST 把这些职位的原始 `salaryDesc` 全部交给模型
- **AND** MUST NOT 因本地类型门槛或无法解析而跳过

#### Scenario: 列表不匹配但要求标记

- **WHEN** 列表阶段返回 `mismatch`、`shouldMarkNotSuit=true`，且该原因对应策略为 `MARK_AS_NOT_SUIT_ON_BOSS` 或 `ON_LOCAL`
- **THEN** 系统进入详情并执行对应标记，MUST NOT 开聊

#### Scenario: 模型不确定则跳过

- **WHEN** 列表或详情阶段模型返回 `unknown`
- **THEN** 该职位 MUST 被跳过，MUST NOT 标记、MUST NOT 开聊

#### Scenario: 模型连续失败则终止

- **WHEN** 列表或详情阶段的模型请求在首次尝试与 2 次重试后仍失败
- **THEN** 系统 SHALL 弹窗说明原因，并以 `LLM_UNAVAILABLE` 终态退出，MUST NOT 继续运行

#### Scenario: 未配置模型时先引导

- **WHEN** Prompt 非空而 `llm.json` 没有可用模型
- **THEN** 系统 SHALL 拉起大语言模型配置助手；用户仍未保存有效配置时 MUST 以 `LLM_UNAVAILABLE` 终止

### Requirement: 职位详情级六维判定

系统 SHALL 对进入详情的候选职位按六个维度（公司名黑名单、BOSS 活跃度、工作地、工作经验、职位名/类型/描述、薪资）判定，并将每个命中的维度以「原因 → 策略」登记进 `notSuitReasonIdToStrategyMap`。当 `jobFilterLlmPrompt` 非空时，本条六维正则判定 MUST NOT 执行——详情阶段改由 AI 判定负责。职位名/类型/描述 MUST 用三条正则按 `matchLogic`（SOME 取或、EVERY 取与）合并，三条正则全空时 MUST 恒判为匹配（不误判为不合适）。薪资 MUST 先按 `SalaryType` 与 `expectSalaryTypeList` 判定：已知类型 `1` 继续按 `expectSalaryCalculateWay` 以月薪或年包口径比较，类型 `2`-`5` 分别使用该类型的期望上下限比较，已知类型不在白名单内 MUST 判为薪资不合适；类型未知 MUST NOT 参与类型白名单，只在至少填写了一个期望薪资范围时登记为「薪资无法解析」，并固定按跳过处理、MUST NOT 标记。活跃度 MUST 由页面文案映射到有序枚举后参与判定；**凡是解析不出活跃度的 MUST 一律按最不活跃处理**（「半年前活跃」一档），覆盖缺失（空、纯空白、`null`、`undefined`）与「取值不在枚举内」两类。

薪资相交的边界语义 SHALL 明确为：

- **闭区间**：两区间仅在端点相等时也算相交；
- **单侧留空即该侧不设限**，MUST NOT 因另一侧已填就把留空那侧当作 0 或当作已填值；
- **未配置的表达**：空值、非数字、负数与 `0` 一律视为「该侧未配置」。把 `0` 当作真实上界会拦下全部职位，而用户填 0 的本意是「没有设置」；
- 期望上下界填反（下界大于上界）时 SHALL 按区间处理，MUST NOT 因填写顺序导致恒不相交；
- 类型 `2`-`5` 的期望区间 MUST 与同类型职位比较，MUST NOT 与类型 `1` 的区间混用。

「解析不出」的两类 SHALL 被区别对待，因为它们的含义不同：

- **页面未提供活跃时间**是常态，系统 MUST NOT 为此逐条告警——那会把日志刷满，真正的信号反而被淹没；
- **取值不在枚举内**意味着枚举已过期，系统 MUST 留下告警。该情形下**所有**职位都会被判为不活跃，其表现是「突然什么都投不出去」，与「确实没有合适职位」无法区分；没有告警就没有任何可检索的线索。

保守处置 SHALL 以「用户启用了该维度」为前提：不活跃阈值被配置为关闭时，系统 MUST NOT 以「拿不到活跃时间」为由拦截任何职位——用户已表达不在乎活跃度，此时拦截是替他加回一条隐形规则。

#### Scenario: 三条正则全空不误判

- **WHEN** 职位名/类型/描述三条期望正则全为空且 matchLogic 为 EVERY
- **THEN** 系统对该维度恒判为匹配，不把职位标记为职位描述不合适

#### Scenario: 薪资区间相交判定

- **WHEN** 职位薪资为 `10-20K`，期望月薪区间与职位区间存在交集
- **THEN** 系统判定薪资维度匹配，不登记薪资不合适原因
- **AND** 期望上下界均未配置时视为 `[-Infinity, Infinity]`，与任意职位区间相交

#### Scenario: 类型 4 日薪区间相交判定

- **WHEN** 职位薪资为 `1000-1200元/天`，类型 `4` 的期望上限为 `1100`
- **THEN** 系统判定薪资维度匹配

#### Scenario: 类型不在白名单

- **WHEN** 职位薪资为 `1000-1200元/天`，而 `expectSalaryTypeList` 只包含 `1`
- **THEN** 系统判定薪资维度不匹配，登记薪资不合适原因

#### Scenario: 类型未知且没有期望范围

- **WHEN** 职位薪资文案为 `面议`，且五组期望薪资范围都为空
- **THEN** 系统 MUST NOT 因薪资登记不合适原因

#### Scenario: 类型未知且填写了期望范围

- **WHEN** 职位薪资文案为 `面议`，且至少填写了一个期望薪资范围
- **THEN** 系统判定薪资无法解析，登记为跳过
- **AND** 该条件 MUST 固定按 `NO_OP` 处理，MUST NOT 触发 BOSS 或本地标记

#### Scenario: 仅端点相碰也算相交

- **WHEN** 职位薪资为 `10-20K`，期望下界与上界均为 `20K`
- **THEN** 系统判定薪资维度匹配

#### Scenario: 单侧留空按不设限处理

- **WHEN** 职位薪资为 `10-20K`，期望下界为 `7K` 而上界留空
- **THEN** 系统判定匹配
- **WHEN** 期望上界为 `20K` 而下界留空
- **THEN** 系统同样判定匹配

#### Scenario: 整段落在职位区间之外则不匹配

- **WHEN** 职位薪资为 `10-20K`，期望上界为 `7K` 且下界留空
- **THEN** 系统判定薪资维度不匹配，登记薪资不合适原因

#### Scenario: 活跃度缺失按不活跃处理

- **WHEN** 职位的 `activeTimeDesc` 为空字符串、纯空白、`null` 或 `undefined`，且活跃度维度启用
- **THEN** 系统将其视为「半年前活跃」，其索引落入阈值内即登记为 BOSS 不活跃

#### Scenario: 取值不在枚举内时按不活跃处理并告警

- **WHEN** 页面给出的活跃时间文案不在枚举内（例如站点改版换了说法）
- **THEN** 系统 SHALL 按最不活跃处理
- **AND** SHALL 留下告警，指出枚举需要更新、否则全部职位都会被判为不活跃

#### Scenario: 关闭活跃度筛选时不因拿不到活跃时间而拦截

- **WHEN** 不活跃阈值被配置为关闭，且某职位拿不到活跃时间
- **THEN** 系统 MUST NOT 因活跃度维度登记该职位为不合适
