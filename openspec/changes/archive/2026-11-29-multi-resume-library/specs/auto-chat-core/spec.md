## MODIFIED Requirements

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
