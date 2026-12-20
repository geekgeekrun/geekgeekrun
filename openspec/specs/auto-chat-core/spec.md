# auto-chat-core Specification

## Purpose
自动开聊的判定主干：把职位来源与筛选条件归一化为可遍历的取值，在列表级先做能判定
的预筛，进入详情后按城市、薪资、工作经验、正则/Prompt、活跃度逐项判定，再按三级
策略决定"标记不合适"的作用范围，最后触发开聊并用摸鱼节流控制节奏。所有判定都经
`mainLoop` 的 hook 契约对外暴露，核心流程本身不依赖具体页面实现。

## Requirements

### Requirement: 职位来源归一化

系统 SHALL 把用户配置的 `jobSourceList` 归一化为可遍历的 `normalizedJobSource`：跳过未启用项、按 `type` 去重，`search` 类型 MUST 展开其 `children`（每个非空关键词展开为一项），若归一化结果为空则 MUST 兜底为一条 `expect` 来源。进入页面后各来源 MUST 被抹平为统一的 `{getIsCurrentActiveSource, setToActiveSource}` 接口，并在落库时映射为 `JobSource` 枚举（expect=1 / recommend=2 / search=3）。

#### Scenario: search 来源展开多关键词
- **WHEN** 某个启用的 `search` 来源含多个非空关键词 children
- **THEN** 系统为每个非空关键词生成一条独立来源项
- **AND** 该来源的 `setToActiveSource` 会清空搜索框、重新输入关键词并回车

#### Scenario: 来源全部为空时的兜底
- **WHEN** 归一化后 `normalizedJobSource` 为空
- **THEN** 系统兜底注入一条 `expect`（期望职位）来源

### Requirement: 筛选条件组合遍历

系统 SHALL 依据 `combineRecommendJobFilterType` 在 ANY_COMBINE 与 STATIC_COMBINE 两种模式间二选一枚举筛选条件组合。ANY_COMBINE 模式 MUST 对城市/薪资/经验/学历/行业/规模六个维度按各自基数约束（城市 0..1、薪资 0..1、行业 0..3、经验/学历/规模 0..length）取笛卡尔积惰性生成；STATIC_COMBINE 模式 MUST 使用用户显式列出的条件（按 key 去重）。含「不限」(code 0) 的维度中 `0` MUST 不与其它值叠加。

#### Scenario: 使用 ANY_COMBINE 模式
- **WHEN** 配置的组合模式为 ANY_COMBINE
- **THEN** 系统对各筛选维度按基数约束枚举子集并取笛卡尔积逐一遍历
- **AND** 城市与薪资各至多取 1 个、行业至多取 3 个

#### Scenario: 使用 STATIC_COMBINE 模式
- **WHEN** 配置的组合模式为 STATIC_COMBINE 且用户未列出任何条件
- **THEN** 系统兜底产出一条各维度数组全空的组合，而非空列表

#### Scenario: 跳过 ANY_COMBINE 的空组合
- **WHEN** 组合模式为 ANY_COMBINE、开启了 `isSkipEmptyConditionForCombineRecommendJobFilter` 且当前组合各维度数组全空
- **THEN** 系统跳过该「全不限」组合，continue 到下一条筛选组合

### Requirement: 筛选条件落到搜索页

系统 SHALL 通过 `setFilterCondition(selectedFilters)` 把一条逻辑组合落到 BOSS 直聘搜索页的下拉与弹窗上。城市维度 MUST 走 `.city-select-dialog` 弹窗，先在热门城市列表按名称精确匹配，匹配不到才回退按首字母索引定位；其余维度 MUST 走悬停下拉并按 `ka` 前缀点选，先取消「已选但不在本条件内」的项再补选缺失项，其中行业 MUST 借助 `code → index` 映射转换为页面下拉序号。

#### Scenario: 城市走弹窗两级定位
- **WHEN** 组合中包含一个城市
- **THEN** 系统先在热门城市列表 `ul.city-list-hot` 中按名称精确匹配点选
- **AND** 若热门列表中不存在则回退到按该城市首字母索引展开后再点选

#### Scenario: 行业维度按 index 点选
- **WHEN** 组合中包含行业 code
- **THEN** 系统通过行业 `codeToIndex` 映射把 code 翻译为页面下拉项 `sel-industry-<index>` 的序号再点击

### Requirement: 职位列表级预筛

系统 SHALL 在每次刷新职位列表数据后立即做列表级预筛，凡能在列表淘汰的职位 MUST 加入 `blockJobNotSuit` 而不进入详情。薪资维度 MUST 先按 `parseSalary` 的计薪类型与 `expectSalaryTypeList` 判定：已知类型不在白名单的职位 MUST NOT 开聊，并按薪资不匹配策略跳过或标记。当城市/经验/薪资任一维度策略为 `NO_OP` 且该维度启用时，城市不在 `expectCityList` 的职位 MUST 被提前拉黑。当 `jobFilterLlmPrompt` 非空时，本条预筛中的薪资部分 MUST NOT 执行——薪资改由 AI 判定负责；城市/经验预筛也仍保持原有 AI 模式约定。

**按城市提前拉黑的前提，是用户确实配置了城市清单**——无论触发它的是城市、经验还是薪资哪一个维度。`expectCityList` 为空时 MUST NOT 执行该动作：空清单下「城市不在清单内」对每个职位都成立，等于无条件拉黑整页，而用户并没有表达过任何城市偏好。

该约束不是边角情形：模板中 `expectCityList` 默认为空、薪资不匹配策略默认为 `NO_OP`，因此「只配置了薪资下限、未配置城市」是**默认可达**的组合。缺少该约束时其表现为一轮下来一个职位都投不出去，且与「当前筛选条件下确实没有职位」无法区分。

#### Scenario: 未勾选计薪方式的职位被预淘汰

- **WHEN** 列表中某职位的薪酬解析为 `元/天`，而 `expectSalaryTypeList` 只包含 `1`
- **THEN** 系统 MUST 按薪资不匹配策略处理该职位；策略为 `NO_OP` 时 MUST 将其 `encryptJobId` 加入 `blockJobNotSuit`，不再进入详情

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

当 `boss.json.jobFilterUseResume === true` 时，AI 匹配 SHALL 把所有**已启用简历**（`resumes.json` 中 `enabled !== false` 的条目）的 LLM 投影按 `# 简历：别名` 分节拼成候选人背景，随列表与详情两阶段的请求一并交给模型；系统提示 MUST 说明：用户筛选要求优先，多份简历视为同一候选人的不同版本、任意一份匹配即视为候选人符合，简历只用于判断匹配程度、不得作为新增筛选条件。未勾选时 MUST NOT 携带任何简历，行为与现状一致。系统 MUST NOT 提供逐个选择简历的控件（`jobFilterUseResume` 只决定是否使用简历）；被关闭的简历 MUST NOT 出现在请求中。勾选时启动前 MUST 校验至少一份启用简历通过有效性判定；没有启用或启用简历均无效时 MUST 阻止启动并提示用户前往「全局设置 → 简历维护」。用户可在提示框中明确选择「继续运行，但不使用简历进行匹配」（10 秒无操作时该选项为默认并自动选择），此时 SHALL 取消勾选 `jobFilterUseResume` 并按不带简历的配置继续；取消或去编辑时不继续。MUST NOT 在用户未明确选择（或未到自动选择时间）时静默以不带简历的方式继续。未勾选时 MUST NOT 因简历状态阻止运行。

列表阶段 SHALL 把当前列表职位（公司、职位名称、经验、学历、薪资、工作地）交给模型，模型返回 `match` / `mismatch` / `unknown` 三态；`unknown` MUST 跳过、不进入详情、不标记。`mismatch` SHALL 携带原因类别（company/experience/education/salary/city/other）与 `shouldMarkNotSuit`：仅当 Prompt 要求标记且该原因对应策略为 BOSS/本地标记时，系统才进入详情执行标记；否则直接跳过。勾选携带简历时，列表阶段请求 SHALL 同时携带所有启用简历的 LLM 投影。

详情阶段 SHALL 把职位名称、类型、描述、BOSS 活跃度（并附公司/经验/学历/薪资/工作地）交给模型；`match` 才开聊，`mismatch` 且 Prompt 要求标记时按 `jobNotActiveStrategy`（活跃度原因）或 `jobNotMatchStrategy`（其余原因）执行，`unknown` MUST 跳过。勾选携带简历时，详情阶段请求 SHALL 同时携带所有启用简历的 LLM 投影。

模型调用失败 SHALL 重试 2 次；仍失败 MUST 弹窗告知用户并以 `LLM_UNAVAILABLE` 终止任务，MUST NOT 静默放行或降级为「全部符合」。

每次运行记录筛选条件快照时 SHALL 记录是否使用简历与（勾选时）启用简历内容的摘要哈希（MUST NOT 记录简历正文）；启用简历集合或内容变化时，同一 Prompt 的两次运行 SHALL 产生不同的快照。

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

- **WHEN** AI 模式下职位薪酬为 `1000-1200元/天`
- **THEN** 系统 MUST 把该职位连同 `salaryDesc` 一起送给模型
- **AND** MUST NOT 在本地按类型白名单或薪资范围拦截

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

#### Scenario: 勾选时携带所有启用简历

- **WHEN** 用户勾选「使用简历进行匹配」，简历库启用「简历1」「简历2」，关闭「简历3」
- **THEN** 列表与详情两阶段请求 MUST 都包含「简历1」「简历2」的 LLM 投影
- **AND** MUST NOT 包含「简历3」的内容

#### Scenario: 未勾选时不携带简历

- **WHEN** `jobFilterUseResume` 缺失或为 `false`
- **THEN** 列表与详情请求 MUST NOT 携带任何简历
- **AND** 即使存在启用简历或启用简历无效，也 MUST NOT 阻止运行

#### Scenario: 勾选但没有可用简历时让用户选择

- **WHEN** `jobFilterUseResume === true`，但没有启用任何简历，或启用简历均未通过有效性判定
- **THEN** 系统 MUST 暂停启动并弹出「取消 / 好的，去编辑我的简历 / 继续运行，但不使用简历进行匹配」对话框
- **AND** 只有用户明确选择继续（或 10 秒倒计时结束自动选择）时，才 SHALL 取消勾选并按不带简历的配置继续
- **AND** 取消或去编辑时 MUST NOT 继续运行

#### Scenario: 简历变化反映在筛选条件快照

- **WHEN** 两次运行都勾选使用简历且使用相同 Prompt 与模型，但启用简历的集合或内容不同
- **THEN** 两次运行的筛选条件快照 MUST 不同
- **AND** 快照中 MUST NOT 包含简历正文

### Requirement: 职位详情级六维判定

系统 SHALL 对进入详情的候选职位按六个维度（公司名黑名单、BOSS 活跃度、工作地、工作经验、职位名/类型/描述、薪资）判定，并将每个命中的维度以「原因 → 策略」登记进 `notSuitReasonIdToStrategyMap`。当 `jobFilterLlmPrompt` 非空时，本条六维正则判定 MUST NOT 执行——详情阶段改由 AI 判定负责。职位名/类型/描述 MUST 用三条正则按 `matchLogic`（SOME 取或、EVERY 取与）合并，三条正则全空时 MUST 恒判为匹配（不误判为不合适）。薪资 MUST 先按 `SalaryType` 与 `expectSalaryTypeList` 判定：类型 `1` 继续按 `expectSalaryCalculateWay` 以月薪或年包口径比较，类型 `2`-`5` 分别使用该类型的期望上下限比较，已知类型不在白名单内 MUST 判为薪资不合适。BOSS 薪酬没有「面议」，不得新增未知薪资的跳过或标记语义。活跃度 MUST 由页面文案映射到有序枚举后参与判定；**凡是解析不出活跃度的 MUST 一律按最不活跃处理**（「半年前活跃」一档），覆盖缺失（空、纯空白、`null`、`undefined`）与「取值不在枚举内」两类。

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

### Requirement: 标记不合适的三级策略与作用域

系统 SHALL 以固定优先级裁决多维度同时命中的不合适职位：先执行策略为 `MARK_AS_NOT_SUIT_ON_BOSS` 的原因，否则执行 `MARK_AS_NOT_SUIT_ON_LOCAL`，再否则执行 `NO_OP`，每轮 MUST 只处理一个原因并把职位加入 block set 后重扫列表。启用公司白名单时系统默认只对白名单内职位进详情；当某维度的 `strategyScopeOptionWhenMarkJobXxxNotMatch` 设为 `ALL_JOB` 时，白名单外职位 MUST 也进详情以便在 BOSS 侧标记不合适。

#### Scenario: 多维度命中按优先级只处理一个
- **WHEN** 一个职位同时命中多个维度且其中至少一个策略为 `MARK_AS_NOT_SUIT_ON_BOSS`
- **THEN** 系统仅执行该 BOSS 侧标记原因的 handler，随后 continue 重扫列表
- **AND** 被标记职位已进 block set，重扫时被跳过

#### Scenario: ALL_JOB 作用域放行白名单外职位进详情
- **WHEN** 启用公司白名单、某维度策略非 NO_OP 且其作用域为 `ALL_JOB`，职位公司不在白名单
- **THEN** 系统仍让该职位进入详情，以便在 BOSS 侧把它标记不合适清出推荐流

### Requirement: 开聊触发

系统 SHALL 仅在候选职位六维全部匹配后触发开聊。点击前 MUST 再过两道放行闸：启用公司白名单时重测白名单与 block set，以及「立即沟通」按钮 `innerHTML` 必须恰为 `立即沟通`（否则说明已沟通过，加入 `blockBossNotNewChat` 跳过）。点击后 MUST 用 `waitForResponse` 精确匹配带对应 `jobId` 的 `friend/add.json`，并对二次确认弹窗（剩 N 次机会等）点确认后递归再等一次响应；命中「今日沟通人数已达上限」时 MUST 抛 `STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT`。

#### Scenario: 按钮文案非「立即沟通」时跳过
- **WHEN** 候选职位详情的沟通按钮 `innerHTML` 不等于 `立即沟通`
- **THEN** 系统判定已沟通过，将该 boss 加入 `blockBossNotNewChat` 并跳过，不点击

#### Scenario: 二次确认弹窗递归处理
- **WHEN** `friend/add.json` 返回 `bizCode === 1` 且提示剩余沟通机会
- **THEN** 系统点击确认按钮后重新等待一次加好友响应并递归处理

#### Scenario: 当日配额耗尽
- **WHEN** 加好友响应提示「今日沟通人数已达上限，请明天再试」
- **THEN** 系统抛出 `STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT`
- **AND** worker MUST 以 `DAILY_QUOTA_EXHAUSTED` 终态退出，MUST NOT 在当夜睡一小时后重试、也 MUST NOT 软重启浏览器
- **AND** 守护进程 SHALL 按不可重启的终态发出通知，供无人值守的用户次日处理

### Requirement: sage time 休整期节流

系统 SHALL 通过 `waitForSageTimeOrJustContinue` 在来源切换、翻页、看详情、标记、开聊等关键动作前后计数，累计操作次数严格大于 `sageTimeOpTimes` 时 MUST 依次触发 `sageTimeEnter` 钩子、睡 `sageTimePauseMinute` 分钟、触发 `sageTimeExit` 钩子并清零计数。配置项 MUST 做归一化：`isSageTimeEnabled` 默认 true、`sageTimeOpTimes` 非法或 <1 回落 100、`sageTimePauseMinute` 非法或 <0 回落 15 且 `=== 0` 时强制关闭休整。

#### Scenario: 达阈值触发休整
- **WHEN** 累计的 `recordedOpCount` 严格大于 `sageTimeOpTimes`
- **THEN** 系统触发 `sageTimeEnter`、睡 `sageTimePauseMinute` 分钟、触发 `sageTimeExit`，然后把计数清零

#### Scenario: 暂停分钟为 0 时关闭休整
- **WHEN** `sageTimePauseMinute` 归一化为 0
- **THEN** 系统强制 `isSageTimeEnabled` 为 false，不再触发任何休整暂停

### Requirement: mainLoop hook 接口契约完整性

凡调用 `mainLoop(hooks)` 的宿主（P8 删除 CLI 脚手架包后，现仅剩 worker `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`；下方「CLI 注册持久化插件不崩溃」场景中的 CLI 入口即指此前的 `run-core-of-geek-auto-start-chat-with-boss/main.mjs`，该包已删除）SHALL 在其 `hooks` 对象中提供 `mainLoop` 所触发、以及所注册插件（如 `SqlitePlugin`）所 tap 的**全部** hook。其中 `jobDetailIsGetFromRecommendList`（`AsyncSeriesHook(['userInfo'])`）与 `jobMarkedAsNotSuit`（`AsyncSeriesHook(['positionInfoDetail', 'markDetail'])`）属必备接口：前者被 `mainLoop` 以可选链 `?.promise` 调用、被 `SqlitePlugin` 以 `tapPromise` 注册；后者被 `mainLoop` 以无可选链的 `.promise` 在多处调用、同样被 `SqlitePlugin` 以 `tapPromise` 注册。宿主注册插件（`plugin.apply(hooks)`）时 MUST NOT 因缺失 hook 而抛出 `TypeError`。

#### Scenario: CLI 注册持久化插件不崩溃

- **WHEN** CLI 入口在 `mainLoop` 之前调用 `initPlugins(hooks)` → `SqlitePlugin.apply(hooks)`
- **THEN** `hooks.jobDetailIsGetFromRecommendList` 与 `hooks.jobMarkedAsNotSuit` 均已定义
- **AND** 插件对二者的 `tapPromise` 注册成功、不抛 `TypeError`，流程正常进入 `mainLoop`

#### Scenario: 标记不合适事件在无可选链调用下安全触发

- **WHEN** `mainLoop` 运行至以无可选链的 `hooks.jobMarkedAsNotSuit.promise(...)` 触发「标记不合适」事件
- **THEN** 因宿主已定义该 hook，调用正常执行并驱动已注册的插件回调（如 SqlitePlugin 落库）

#### Scenario: 宿主 hook 集与 mainLoop 契约一致

- **WHEN** 新增或修改一个调用 `mainLoop` 的宿主
- **THEN** 该宿主 SHALL 定义 `mainLoop` 所触发及其注册插件所消费的全部 hook，缺一不可

### Requirement: AI 筛选的薪资判定口径

AI 职位筛选（`jobFilterLlmPrompt` 非空）在列表与详情两个阶段 SHALL 对薪资采用与确定性筛选一致的
**区间相交、边界含端点**语义，MUST NOT 把「职位标注区间的上限恰好等于期望下限」判为薪资不符合。

- 「N以上」SHALL 视为 `[N, +∞)`；「N以下」SHALL 视为 `[0, N]`；「A-B」SHALL 视为 `[A, B]`；
  未配置的一侧不设限。
- 只有当职位上限低于期望下限，或职位下限高于期望上限时，薪资才 SHALL 判为不符合。
- 月薪 K 与年包（万）SHALL 按「月薪 × 发薪月数 ÷ 10」折算成万元/年后比较，未写发薪月数按 12 个月；
  不同计薪方式（月薪 K / 元每月 / 元每周 / 元每天 / 元每小时）之间 MUST NOT 跨单位直接比较数字。
- 职位薪资文案解析不出区间时 MUST NOT 据此判为不符合。
- 判定口径发生变化时，系统 MUST NOT 继续返回按旧口径产生的缓存判定。

#### Scenario: 期望下限与职位上限相等的端点相交

- **WHEN** 用户 Prompt 要求「月薪 40K以上」，职位标注「20-40K」
- **THEN** 列表阶段 MUST 把该职位放入 `match`（薪资符合）
- **AND** 详情阶段 MUST NOT 再以薪资为由判为 `mismatch`

#### Scenario: 职位上限低于期望下限

- **WHEN** 用户 Prompt 要求「月薪 40K以上」，职位标注「15-35K」
- **THEN** 系统 MUST 判为薪资不符合
- **AND** 列表阶段 MUST 以 `salary` 原因类别返回 `mismatch`

#### Scenario: 年包按发薪月数折算后比较

- **WHEN** 用户 Prompt 要求「年包 26万以上」，职位标注「10-20K·13薪」（折算 13-26 万/年）
- **THEN** 系统 MUST 因 26 万端点相交判为薪资符合

#### Scenario: 不同计薪方式不跨单位比较

- **WHEN** 用户 Prompt 只投递月薪 K 的职位，职位标注「300-500元/天」
- **THEN** 系统 MUST 判为薪资不符合
- **AND** MUST NOT 把「300-500」与「月薪 K」的数字直接比较后放行

#### Scenario: 薪资文案解析不出区间不据此淘汰

- **WHEN** 职位薪资文案无法解析成区间
- **THEN** 系统 MUST NOT 仅凭薪资把该职位判为不符合
- **AND** 该职位 SHALL 按其它可见字段继续判定

#### Scenario: 判定口径变化后不复用旧缓存

- **WHEN** 筛选提示词的判定口径已更新，而用户 Prompt 与职位字段未变
- **THEN** 系统 MUST NOT 返回按旧口径产生的缓存判定
- **AND** 该职位 SHALL 重新请求模型判定

### Requirement: 模拟运行的 AI 判定缓存

以「用当前配置模拟运行」启动 AI 职位筛选时，系统 SHALL 在列表阶段与详情阶段先按内容哈希查找已有判定结果；命中时 MUST 直接采用且 MUST NOT 为该职位发起模型请求，未命中时才请求模型，并在成功后写入缓存。缓存的内容口径 MUST 与「测试筛选条件」的 AI 验证一致，使两者可以互相复用。缓存身份 MUST 包含本次判定实际使用的**所有启用简历**的 LLM 投影摘要哈希；启用简历集合或内容变化后，旧缓存 MUST NOT 被复用。

真实运行 MUST NOT 读写该缓存。缓存记录缺失、内容损坏或读取失败 MUST 按未命中处理；缓存写入失败 MUST 只记录日志，MUST NOT 中断列表筛选、详情判定、开聊或标记流程。

模拟运行产生的判定结果 SHALL 能在已打开的 mock 预览中查看；预览未打开时，运行结束 SHALL 给出可打开预览查看结果的提示。

#### Scenario: 命中缓存不调用模型

- **WHEN** 模拟运行遇到一个在当前 Prompt、模型、判定口径版本、启用简历投影与职位字段下已有缓存结果的职位
- **THEN** 系统 SHALL 直接使用缓存结果
- **AND** MUST NOT 为该职位发起模型请求

#### Scenario: 未命中时请求并回写

- **WHEN** 模拟运行遇到缓存中不存在的职位
- **THEN** 系统 SHALL 按主流程的列表或详情阶段请求模型
- **AND** 成功取得判定后 SHALL 写入缓存

#### Scenario: 判定口径版本变化后重新请求

- **WHEN** 筛选判定口径版本变化，而用户 Prompt、模型与职位字段都未变
- **THEN** 模拟运行 MUST NOT 复用按旧口径写入的缓存
- **AND** SHALL 重新请求模型并回写新结果

#### Scenario: 真实运行不使用缓存

- **WHEN** 用户启动的是真实开聊而非模拟运行
- **THEN** 系统 MUST NOT 读取或写入该缓存
- **AND** 判定行为与开启缓存前保持一致

#### Scenario: 缓存读取失败按未命中

- **WHEN** 缓存记录缺失、无法解析或缺少必要字段
- **THEN** 系统 SHALL 视为没有缓存
- **AND** 正常请求模型并继续运行

#### Scenario: 缓存写入失败不中断运行

- **WHEN** 判定成功但缓存写入失败
- **THEN** 系统 SHALL 继续使用本次判定结果
- **AND** MUST NOT 因缓存写入失败终止运行或改变判定

#### Scenario: Prompt 或职位变化后不复用旧结果

- **WHEN** 模拟运行使用的 Prompt、模型或职位字段与缓存产生时不同
- **THEN** 系统 MUST NOT 采用旧缓存
- **AND** SHALL 重新请求模型

#### Scenario: 启用简历变化后不复用旧结果

- **WHEN** 模拟运行使用的启用简历集合或内容与缓存产生时不同
- **THEN** 系统 MUST NOT 采用旧缓存
- **AND** SHALL 重新请求模型并回写新结果

#### Scenario: 模拟结果在预览中可见

- **WHEN** 模拟运行产生了新的 AI 判定结果且 mock 预览已打开
- **THEN** 预览 SHALL 在后续刷新中展示这些职位的判定
- **WHEN** 模拟运行时 mock 预览未打开
- **THEN** 运行结束 SHALL 提示用户可以打开预览查看 AI 判定结果

#### Scenario: 模拟运行仍不写业务记录

- **WHEN** 模拟运行完成
- **THEN** 系统 MUST NOT 写入开聊记录或不合适标记记录
- **AND** MUST NOT 向真实 BOSS 站点发送请求

### Requirement: 薪酬计薪方式模型与比较口径

系统 SHALL 用 `SalaryType` 区分职位页面薪酬文案的计薪方式：`1` = 月薪 K（`15-20K`、`15-20K·14薪`）；`2` = 元/月（`10000-15000元/月`）；`3` = 元/周（`1000-1200元/周`）；`4` = 元/天（`1000-1200元/天`）；`5` = 元/时（`100-500元/时`，兼容「元/小时」）。数据库中没有 `salaryType` 的历史行，若存在可用的 `salaryLow`/`salaryHigh`，读取时 SHALL 按类型 `1` 处理；页面文案无法归入五类时 MUST 返回类型未知，MUST NOT 猜测成某个已支持类型。

薪酬解析 SHALL 同时返回数值区间、发薪月数与计薪类型：类型 `1` 解析 `xx-xxK` 与 `·N薪`；类型 `2`-`5` 解析 `xx-xx元/<单位>`。解析 MUST 只接受双端区间；单值（`200元/天`）、单边开放（`100元/时以上`）MUST 返回类型未知。`元/小时` 与 `元/时` 等价；全角/半角斜杠、数字与单位之间的空白 SHALL 被容忍。BOSS 薪酬没有「面议」；非五类区间的异常文案 MUST NOT 作为产品筛选场景。

职位薪资是否匹配 SHALL 按以下顺序判定：

- 已知类型不在 `expectSalaryTypeList` 内 MUST 判为薪资不合适；
- 类型 `1` SHALL 继续按 `expectSalaryCalculateWay` 以月薪 K 或年包口径比较，年包口径按 `月薪 × 薪数 ÷ 10` 折算，缺 `salaryMonth` 时按 `12` 个月计算；
- 类型 `2`-`5` SHALL 分别使用该类型的期望上下限做闭区间相交比较，MUST NOT 跨单位换算；
- 某类型已在白名单内但该类型两侧期望值都未配置时，MUST 视为该类型不设薪资限制。

已知类型不在白名单与类型内区间不匹配 MUST 都归入薪资维度不合适，并复用 `expectSalaryNotMatchStrategy` 与 `strategyScopeOptionWhenMarkSalaryNotMatch`。BOSS 薪酬没有「面议」，不得新增面议/未知薪资的标记原因或跳过语义。

#### Scenario: 五种计薪方式分别解析

- **WHEN** 页面薪酬文案分别为 `15-20K·14薪`、`10000-15000元/月`、`1000-1200元/周`、`1000-1200元/天`、`100-500元/时`
- **THEN** 解析结果的类型 MUST 分别为 `1`、`2`、`3`、`4`、`5`，数值区间 MUST 与文案一致
- **AND** 只有类型 `1` 的解析结果 MAY 带 `month`

#### Scenario: 单值与单边开放不识别

- **WHEN** 页面薪酬文案为 `200元/天` 或 `100元/时以上`
- **THEN** 解析结果的类型 MUST 为未知
- **AND** 系统 MUST NOT 把它当作类型 `4` 或 `5`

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

系统 SHALL 在每次刷新职位列表数据后，对职位先判计薪类型白名单，再决定是否进入详情或开聊。未勾选计薪方式的已知类型职位 MUST NOT 开聊；当薪资不匹配策略为 `NO_OP` 时 MUST 在列表阶段加入 `blockJobNotSuit` 并跳过，当策略为 BOSS/本地标记时 MUST 按该策略处理。BOSS 薪酬没有「面议」，不得新增未知薪资的列表跳过分支。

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

### Requirement: 模拟运行的配置快照与页面操作完整性

以「用当前配置模拟运行」启动 worker 时，系统 SHALL 基于点击时刻的配置生成一份不可变快照，并让 worker 与该次运行的预览展示使用该快照。运行期间在配置界面修改筛选条件 SHALL 只影响之后的预览或运行，MUST NOT 影响当次运行；worker 被守护进程重启后 MUST 继续使用同一份快照，而不是重新读取界面最新配置。

模拟运行可以复用 AI 评估缓存跳过模型请求；但缓存命中 MUST NOT 跳过页面操作。列表遍历、打开职位详情、开聊、标记不合适等操作 SHALL 按判定结果对每个职位真实发生一次，缓存结果只作为向用户展示的内容。

#### Scenario: 运行期间修改配置不影响当次运行

- **WHEN** 模拟运行启动后，用户在配置页修改筛选条件或 Prompt
- **THEN** 当次运行继续使用启动时的配置快照
- **AND** 预览页在运行期间也 SHALL 以该快照展示筛选结果

#### Scenario: worker 重启仍使用同一快照

- **WHEN** 模拟运行的 worker 异常退出后由守护进程重启
- **THEN** 重启后的 worker SHALL 读取与首次启动相同的配置快照
- **AND** MUST NOT 读取运行期间修改后的界面配置

#### Scenario: 全量缓存命中仍执行页面操作

- **WHEN** 模拟运行中每个职位都命中列表与详情缓存
- **THEN** 系统 SHALL 跳过模型请求
- **AND** 仍然 SHALL 遍历列表、打开每个待判定职位的详情，并按判定对职位开聊或标记不合适
- **AND** 在 dry-run 下 MUST NOT 写入开聊或不合适标记等业务记录

#### Scenario: 正则模式不读写 AI 缓存

- **WHEN** 模拟运行使用字符串/正则筛选模式
- **THEN** 系统 MUST NOT 读取或写入 AI 评估缓存

### Requirement: 模拟运行的评估进度上报

模拟运行 SHALL 向预览服务上报 AI 评估进度，使预览页能展示实时计数。上报 MUST 只发生在模拟运行；真实运行 MUST NOT 上报，也不受影响。

计数以职位为单位：`共` 为本次运行已发现、需要 AI 评估的职位数；`已完成` 为已得到最终判定的职位数；`正在评估` 为已提交给模型、尚未返回的职位数；`待评估` 为已发现但尚未提交给模型的职位数。`来自缓存` 为最终判定完全由缓存提供的已完成职位数；`全新评估` 为本次运行至少发起过一次真实模型请求的已完成职位数。系统 SHALL 维持 `共 = 已完成 + 正在评估 + 待评估` 与 `已完成 = 来自缓存 + 全新评估`。

进度上报 MUST NOT 中断运行：上报失败只记录日志，缓存命中、页面操作与最终判定继续。上报 SHALL 在列表批次开始/结束与详情判定完成时触发，并 SHOULD 做节流以避免逐条请求拖慢运行。

#### Scenario: 列表批次更新进度

- **WHEN** 列表阶段一批职位开始或完成评估
- **THEN** 系统 SHALL 更新正在评估、待评估与已完成计数
- **AND** 命中缓存的职位计入来自缓存，发起模型请求的职位计入全新评估

#### Scenario: 详情判定更新进度

- **WHEN** 一个职位进入详情阶段并完成判定
- **THEN** 系统 SHALL 将该职位计入已完成
- **AND** 若该职位此前在列表阶段命中缓存、但详情阶段发起了模型请求，仍 SHALL 计入全新评估

#### Scenario: 上报失败不中断运行

- **WHEN** 进度上报请求失败或预览服务不可达
- **THEN** 系统 SHALL 只记录日志并继续运行
- **AND** MUST NOT 改变缓存命中、页面操作或最终判定

#### Scenario: 真实运行不上报

- **WHEN** 用户启动的是真实开聊而非模拟运行
- **THEN** 系统 MUST NOT 发送任何评估进度上报
- **AND** 判定与页面操作行为与未启用上报时一致

### Requirement: AI 筛选的工作经验与职位方向判定口径

AI 职位筛选（`jobFilterLlmPrompt` 非空）在列表与详情两个阶段 SHALL 对工作经验采用与薪资一致的
**区间相交、边界含端点**语义；详情阶段 SHALL 以职位描述的实际职责、工作内容与所需技能作为职位
方向判定的主要依据（不限行业：研发看具体技术方向，销售看业务方向与客户，行政看职能范围，产品
看产品领域），MUST NOT 只凭职位类型或职位名称匹配就判为符合。

工作经验：

- 「A-B 年」SHALL 视为 `[A, B]`，「N 年以上」SHALL 视为 `[N, +∞)`，「N 年以内」SHALL 视为
  `[0, N]`；「经验不限」「在校/应届」等不含年数的文案 SHALL 视为不设经验限制。
- 职位经验区间与用户期望区间有任何重叠（包括只在端点相等）时 SHALL 判为符合；用户给出多个
  经验区间时，与其中任意一个区间相交即 SHALL 判为符合；只有与所有期望区间都不相交时，经验才
  SHALL 判为不符合。
- 职位经验文案解析不出年数区间时 MUST NOT 据此判为不符合。
- 判定口径发生变化时，系统 MUST NOT 继续返回按旧口径产生的缓存判定。

职位方向：

- 职位描述（`postDescription`）SHALL 是职位实际职责、工作内容与所需技能的主要依据；职位类型
  （`positionName`，BOSS 分类）与职位名称（`jobName`）只是线索，招聘者可能选错分类或笼统填写。
- 当用户要求了职业方向（职位关键词、职位类型或职位名称），而职位类型/名称看起来匹配、职位
  描述的实际职责、工作内容与所需技能却明显属于另一职业方向时，详情阶段 MUST 判为 `mismatch`，
  并以 `jobDetail` 作为原因类别。
- 职位描述中偶然出现一次目标方向的关键词 MUST NOT 被当作方向匹配的证据。
- 职位描述信息不足、无法判断方向时，MUST NOT 仅凭职位类型/名称与用户要求不一致判为不符合。

#### Scenario: 工作经验区间相交

- **WHEN** 用户 Prompt 要求「2-10 年」，职位标注「1-3 年」
- **THEN** 列表阶段 MUST 把该职位放入 `match`（经验符合）
- **AND** 详情阶段 MUST NOT 再以工作经验为由判为 `mismatch`

#### Scenario: 工作经验完全不相交

- **WHEN** 用户 Prompt 要求「2-10 年」，职位标注「1 年以内」
- **THEN** 系统 MUST 判为经验不符合
- **AND** 列表阶段 MUST 以 `experience` 原因类别返回 `mismatch`

#### Scenario: 非年数经验文案不设限制

- **WHEN** 用户 Prompt 要求「2-10 年」，职位标注「经验不限」或「在校/应届」
- **THEN** 系统 MUST NOT 仅凭工作经验把该职位判为不符合
- **AND** 该职位 SHALL 按其它可见字段继续判定

#### Scenario: 职位类型匹配但描述指向另一职业方向

- **WHEN** 职位名称与职位类型为「前端开发工程师」，而职位描述的实际工作内容是游戏客户端开发，
  与用户要求的 Web 前端方向无关
- **THEN** 详情阶段 MUST 判为 `mismatch`
- **AND** 原因类别 MUST 为 `jobDetail`
- **AND** MUST NOT 因职位类型/名称匹配而判为符合

#### Scenario: 非技术岗位的方向冲突

- **WHEN** 用户要求销售方向，职位名称与职位类型为「销售经理」，而职位描述的实际工作是行政后勤
  或客服支持，与销售职责无关
- **THEN** 详情阶段 MUST 判为 `mismatch`
- **AND** 原因类别 MUST 为 `jobDetail`

#### Scenario: 描述实质匹配时不误判

- **WHEN** 职位类型/名称与职位描述都指向用户要求的职业方向
- **THEN** 系统 MUST NOT 以「类型与描述冲突」为由判为不符合

#### Scenario: 描述信息不足不据此淘汰

- **WHEN** 职位描述过短或缺失，无法判断实际职业方向
- **THEN** 系统 MUST NOT 仅凭职位类型/名称与用户要求不一致判为不符合
- **AND** 该职位 SHALL 按其它可见字段继续判定

#### Scenario: 判定口径变化后不复用旧缓存

- **WHEN** 筛选提示词的判定口径已更新，而用户 Prompt 与职位字段未变
- **THEN** 系统 MUST NOT 返回按旧口径产生的缓存判定
- **AND** 该职位 SHALL 重新请求模型判定

### Requirement: 自动开聊核心运行在 Playwright Chromium 基座

自动开聊核心 SHALL 通过 Playwright Chromium 基座启动浏览器并执行全部页面操作，包括导航、列表/详情读取、点击、输入、等待响应、cookie/localStorage 注入与关闭。MUST NOT 依赖 Puppeteer、puppeteer-extra 或 `PUPPETEER_EXECUTABLE_PATH`。

浏览器 SHALL 使用显式 `executablePath`；任务结束时 SHALL 关闭 Playwright context/browser，MUST NOT 依赖 `browser.process()` 等 Puppeteer 专属句柄。页面 `__vue__` 取值 SHALL 只返回 JSON 可序列化字段，MUST NOT 把 Vue 实例或响应式对象带过 `page.evaluate` 边界。

本迁移 MUST NOT 改变业务语义：筛选条件、列表粗筛、详情复核、开聊、标记不合适、AI 匹配记录、重试次数、退出原因与 SageTime 节奏 SHALL 与迁移前一致。

#### Scenario: 自动开聊 worker 启动浏览器

- **WHEN** 自动开聊 worker 开始一轮运行
- **THEN** 它 SHALL 经 Playwright Chromium 基座启动，显式传入已解析的浏览器路径
- **AND** MUST NOT 设置或读取 `PUPPETEER_EXECUTABLE_PATH`

#### Scenario: 页面读取与动作使用 Playwright 语义

- **WHEN** 核心读取职位列表/详情、点击职位或开聊按钮、等待 `friend/add.json` 等响应
- **THEN** 它 SHALL 使用 Playwright 的页面/元素/等待接口
- **AND** `__vue__` 读取结果 MUST 是可 JSON 序列化的字段子集

#### Scenario: 关闭与失联收尾

- **WHEN** 一轮运行结束、任务被停止，或与守护进程失联
- **THEN** 核心 SHALL 关闭 Playwright context/browser
- **AND** 退出原因与进程清理语义 SHALL 与迁移前一致

#### Scenario: 业务结果与迁移前等价

- **WHEN** 用同一份配置、同一批职位在迁移前后各跑一轮
- **THEN** 筛选通过/不通过、开聊、标记、落库条数与退出原因 SHALL 一致
- **AND** 任何差异 MUST 逐条归因为迁移回归或有意变更，MUST NOT 静默接受

### Requirement: 列表翻页逐页等待且 AI 判定分批

自动开聊核心 SHALL 在每次下滚加载职位列表时等待该页 `joblist` 响应后再读取列表，MUST NOT 在未收到新页响应时连续滚动到列表底部。列表阶段送给模型的未分析职位 SHALL 按固定批大小拆分，单次请求 MUST NOT 包含无上限的职位数量。

#### Scenario: 下滚加载下一页

- **WHEN** 列表需要下滚加载更多职位
- **THEN** 核心 SHALL 等待该页 `joblist` 请求的响应
- **AND** 若连续滚动超过约定时长仍无新页请求，SHALL 以明确错误终止本页加载，MUST NOT 无等待滚到底部

#### Scenario: 一次发现大量未分析职位

- **WHEN** 列表阶段有超过单批上限的未分析职位
- **THEN** 核心 SHALL 分批请求模型
- **AND** 每批决策 SHALL 按原列表下标合并，缓存回写 SHALL 与批次对应

### Requirement: 整轮遍历结束后的等待与空转提示

所有职位来源遍历完一轮后，系统 SHALL 等待后重开推荐页继续下一轮；等待时长的默认取值 MUST 在 20–50 秒之间随机。

宿主 SHALL 以「本轮是否发生过新的开聊或标记不合适」判定空转。连续 **3 轮**都没有发生时：

- 系统 MUST 通过通知通道发出一条「当前没有更多可开聊的职位，任务继续运行」的提示，且同一空转周期内 MUST 只发一次；
- 系统 MUST 把整轮之间的等待放慢到 **5 分钟**。

一旦出现新的开聊或标记不合适，空转计数与「已通知」标记 MUST 清零、等待时长恢复默认。系统 MUST NOT 因空转而退出任务——BOSS 会陆续推送新职位，继续等待是有价值的。

#### Scenario: 连续空转触发提示并放慢刷新

- **WHEN** 连续 3 轮遍历都没有新的开聊或标记不合适
- **THEN** 系统发出一条空转提示，并把后续整轮等待改为 5 分钟

#### Scenario: 同一空转周期只提示一次

- **WHEN** 空转提示已发出，后续轮次仍然没有新动作
- **THEN** 系统 MUST NOT 重复发送提示，等待时长保持 5 分钟

#### Scenario: 出现新动作后恢复

- **WHEN** 空转提示发出后某一轮出现了新的开聊或标记不合适
- **THEN** 空转计数与已通知标记清零，等待时长恢复为默认的 20–50 秒
