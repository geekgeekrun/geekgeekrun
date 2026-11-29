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
