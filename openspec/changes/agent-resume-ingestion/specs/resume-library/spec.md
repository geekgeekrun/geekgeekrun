# resume-library Delta

## ADDED Requirements

### Requirement: Agent 简历导入接口

daemon SHALL 提供 `POST /api/resumes` 与 MCP 写类工具 `import_resumes`，用于把 Agent 本次解析的全部结构化简历导入简历库，语义为「以本次上传为准」。

- 请求 SHALL 接受非空数组 `resumes`，每项包含 `content`（结构化简历对象）与可选 `alias`、`enabled`。
- 服务端 SHALL 用与应用导入相同的规范化逻辑校验每一条；任意一条非法或为空 MUST 拒绝整批（400）且不写文件。
- 每条导入简历 SHALL 与现有简历按「规范化后内容」比较：
  - 命中已有条目时 MUST 直接启用该条并复用其 id，MUST NOT 追加重复条目；
  - 未命中时 SHALL 追加新条目并默认启用。
- 导入完成后，除命中复用的条目外，其余历史简历 MUST 被置为停用，但条目与内容 MUST 保留。
- 同一批内重复出现的内容 SHALL 只保留一条。
- `alias` 去空白后长度 MUST ≤ 30；新条目缺省 SHALL 使用 `简历<最终序号>`。
- 简历库总条数（含历史）超过 20 时 MUST 拒绝整批。
- 现有 `resumes.json` 不是合法 JSON 数组时 MUST 返回错误并保留原文件，MUST NOT 覆盖。
- 成功响应 MUST 只包含 `count` / `disabledExisting` 与 `added` 元数据（`id` / `alias` / `enabled` / `schemaVersion` / `reused`），MUST NOT 回传简历正文。

#### Scenario: 以本次上传为准

- **WHEN** 简历库已有启用简历 A，Agent 导入内容不同的 B
- **THEN** A 被停用但保留，B 追加并启用
- **AND** 响应只返回元数据，不含正文

#### Scenario: 命中已有简历

- **WHEN** Agent 导入的简历与库里已有简历 C 内容一致
- **THEN** 不追加新条目，直接启用 C
- **AND** 响应中该条 `reused: true` 并返回 C 的 id

#### Scenario: 一次上传多份

- **WHEN** 用户一次上传 2 份简历并一次调用 `import_resumes`
- **THEN** 未命中的追加、命中的复用，全部启用；其余历史停用
- **AND** 任一非法则整批不写

#### Scenario: 简历文件损坏

- **WHEN** `resumes.json` 不是合法 JSON 数组
- **THEN** 接口返回错误，磁盘上的原文件保持不变

#### Scenario: 超过上限

- **WHEN** 历史与新增简历合计超过 20 条
- **THEN** 接口拒绝写入并提示先删除简历

### Requirement: 无有效简历时的降级

AI 匹配前如果 `jobFilterUseResume=true` 但没有任何有效启用简历，系统 SHALL 继续运行，只是本次不携带简历（prompt-only），MUST NOT 因此终止任务。

- 无效（缺少第一条工作经历公司名或第一条项目经历项目名）与停用的简历 MUST NOT 进入 LLM 投影。
- `jobFilterUseResume` 的配置值 MUST NOT 被自动改写；用户补全简历后下一次运行自然恢复。
- 有本地 shell / GUI 时 SHOULD 明确提示「本次不会使用简历匹配」。

#### Scenario: 勾选但无有效简历

- **WHEN** AI 匹配的 Prompt 非空，`jobFilterUseResume=true`，但启用简历都无效或为空
- **THEN** 任务继续运行，LLM 投影中不包含任何简历
- **AND** 不会以 `LLM_UNAVAILABLE` 终止

#### Scenario: 部分启用简历有效

- **WHEN** 启用的简历中只有部分有效
- **THEN** LLM 投影只包含有效的那部分，无效简历被忽略

## MODIFIED Requirements

### Requirement: 启用开关与初始选中

编辑器界面 MUST NOT 展示「默认」标记，也 MUST NOT 提供「设为默认」或类似操作；简历库中没有默认字段，维护窗口打开时选中首条。

每份简历 SHALL 有一个 `enabled` 启用开关，表示是否参与 **AI 匹配筛选**与**已读不回内容生成**。`enabled` 缺省（旧文件或新条目未写）视为 `true`。编辑器侧栏 MUST 在别名左侧提供开关：

- 已保存简历的开关切换 MUST 立即写入 `resumes.json`，不属于未保存修改；
- 新草稿的开关 SHALL 在本地立即生效，随首次保存落盘。

内容消费方 MUST 以**所有启用简历**为输入，MUST NOT 只取某一份简历：已读不回生成与启动前校验始终使用启用池；AI 匹配在勾选「使用简历进行匹配」时使用启用池（未勾选时行为与现状一致，不携带简历）。被关闭的简历 MUST NOT 出现在 Prompt 或有效性判定中。

简历库写入（保存、启用开关、别名、删除）成功后，主进程 MUST 通知设置主窗刷新摘要；AI 匹配页与已读不回页 MUST 在收到通知后立即更新「有没有可用简历」等展示，无需用户重新进入页面。这样从全局设置打开简历维护修改后，页面上的过期「没有可用简历」提示会立即消失。

AI 匹配页的「使用简历进行匹配」复选框下方 SHALL 始终显示说明「把简历里的一部分内容将作为筛选条件发给AI大模型」，并与复选框 label 文本左对齐；当已勾选且没有可用简历（没有启用简历，或启用简历均无效）时，SHALL 在说明下方追加「没有可用简历」提示与「去维护简历」按钮。复选框未勾选时 MUST NOT 显示「没有可用简历」提示。

此时点击「保存配置，并开始求职」或模拟运行 MUST 弹出自定义对话框（MUST NOT 只用 toast）：正文为「你选择了使用简历进行匹配」+ 空行 +（没有启用简历时「但目前没有启用任何简历；您需要在简历维护中启用至少一份简历」；启用简历均无效时「但目前简历内容无效；您需要编辑一下您的简历」）。按钮为「取消」「好的，去编辑我的简历」「继续运行，但不使用简历进行匹配」，第三个 MUST 为 primary 且为默认按钮。

「继续运行」按钮 SHALL 显示 10 秒倒计时，格式为「继续运行，但不使用简历进行匹配(5)」；10 秒无操作 SHALL 自动选择该按钮；用户点击该按钮以外的任意位置后 SHALL 停止倒计时并隐藏数字，不再自动继续。选择「继续运行」SHALL NOT 取消勾选 `jobFilterUseResume`，本次 worker 按不带简历匹配；保留的勾选让下次仍无有效简历时提示再次出现，补全后自然生效；选择「好的」SHALL 打开简历维护且本次运行 MUST NOT 继续；选择「取消」SHALL 不继续。对话框 MUST 禁止点击遮罩或按 Esc 关闭。

#### Scenario: 修改简历后摘要自动刷新

- **WHEN** 用户从全局设置打开简历维护，保存或启用了一份简历
- **THEN** AI 匹配页与已读不回页的简历摘要 SHALL 自动刷新
- **AND** 页面上已显示的「没有可用简历」提示 SHALL 随即消失
- **AND** 用户 MUST NOT 需要重新进入页面才能看到更新

#### Scenario: 不展示默认标记

- **WHEN** 用户打开简历维护窗口
- **THEN** 侧栏 MUST NOT 出现「默认」标记
- **AND** 主区 MUST NOT 出现「设为默认简历」按钮

#### Scenario: 切换启用开关立即持久化

- **WHEN** 用户切换一条已保存简历的启用开关
- **THEN** 新状态 SHALL 立即写入 `resumes.json`
- **AND** 该条目 MUST NOT 因此出现未保存蓝点
- **AND** 下一次 AI 匹配 / 已读不回运行 SHALL 按新状态使用简历

#### Scenario: 关闭的简历不参与

- **WHEN** 简历 A 启用、简历 B 关闭，用户勾选使用简历后运行 AI 匹配，或运行已读不回生成
- **THEN** 发给模型的简历内容 MUST 只包含 A
- **AND** B MUST NOT 参与有效性判定

#### Scenario: 继续运行保留勾选

- **WHEN** 勾选使用简历但没有有效简历，用户选择「继续运行」
- **THEN** `jobFilterUseResume` 保持原值（不写成 false）
- **AND** 本次 worker 不携带简历匹配；下次启动仍无有效简历时提示再次出现

