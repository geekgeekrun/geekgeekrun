## ADDED Requirements

### Requirement: 筛选条件可由 Agent 配置

MCP SHALL 提供写类工具 `configure_filters`，接受用户描述的筛选条件与匹配方式（`regex` / `ai`），经守护进程写入 `boss.json`。

该工具 MUST 默认不注册，只有显式开启写权限（`--write` 或 `GGR_MCP_WRITE_ENABLED=true`）后才出现在工具列表中。

工具 MUST NOT 接受调用方自带的字段对象或整份 `boss.json`；字段的生成、规范化与写入 SHALL 全部在守护进程内完成。

#### Scenario: 默认不暴露

- **WHEN** 未开启写权限
- **THEN** 工具列表中 MUST NOT 出现 `configure_filters`

#### Scenario: 匹配方式缺失或非法

- **WHEN** 调用方未提供 `matchType`，或提供了 `regex` / `ai` 之外的值
- **THEN** 调用 MUST 失败并如实返回错误，MUST NOT 猜测匹配方式

#### Scenario: 大模型未配置

- **WHEN** 守护进程没有可用的大模型配置
- **THEN** 工具 MUST 返回可识别的 `LLM_CONFIG_MISSING` 错误
- **AND** Agent 应引导用户完成大模型配置后重试，MUST NOT 改用手写正则绕过

#### Scenario: 启动状态可判断模型配置

- **WHEN** 调用 `get_startup_state`
- **THEN** 返回值 SHALL 包含 `llmConfigured` 与 `filters.matchType`
- **AND** MUST NOT 包含 `llm.json` 正文、apiKey 或其它凭据
