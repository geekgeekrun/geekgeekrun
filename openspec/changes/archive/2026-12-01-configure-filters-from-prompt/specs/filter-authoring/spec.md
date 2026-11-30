## ADDED Requirements

### Requirement: Prompt 条件可经守护进程写入

系统 SHALL 提供 `POST /api/filters/configure`，把用户用自然语言描述的筛选条件写入 `boss.json`。调用方 MUST 显式给出匹配方式：

- `regex`：与配置页「使用大模型生成筛选条件」使用**同一个**生成器与字段规范化流程（提示词、重试次数、BOSS 城市与职位类型枚举约束一致）；
- `ai`：用户原话 SHALL 原样写入 `jobFilterLlmPrompt`，并将 `jobFilterMatchType` 切换为 `ai`。

写入 MUST 走 `ConfigService` 的原子写并广播 `config-updated`；MUST NOT 由调用方自行拼装或整份覆盖 `boss.json`。

#### Scenario: 正则匹配写入

- **WHEN** 调用方提交 `{ prompt, matchType: "regex" }` 且 `llm.json` 有可用配置
- **THEN** 系统 SHALL 返回生成器规范化后的完整字段集合与 errors，并合并进 `boss.json`
- **AND** `jobFilterMatchType` MUST 为 `regex`

#### Scenario: AI 匹配写入

- **WHEN** 调用方提交 `{ prompt, matchType: "ai" }` 且 `llm.json` 有可用配置
- **THEN** `jobFilterLlmPrompt` MUST 等于用户原话（去首尾空白）
- **AND** `jobFilterMatchType` MUST 为 `ai`
- **AND** 既有筛选字段 MUST 保持不变

#### Scenario: 字段形状与配置页一致

- **WHEN** 生成结果包含 `expectCompanies`
- **THEN** 写入 `boss.json` 的 MUST 是去空白后的字符串数组，MUST NOT 是逗号分隔的字符串

#### Scenario: 大模型未配置

- **WHEN** `llm.json` 中没有可用配置
- **THEN** 端点 SHALL 返回 409 与 `code: LLM_CONFIG_MISSING`
- **AND** MUST NOT 写入 `boss.json`
