## MODIFIED Requirements

### Requirement: llm.json 配置字段

系统 SHALL 以 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json` 作为配置模板，模板 MUST 是仅含单个元素的数组，每个元素 MUST 支持字段 `providerCompleteApiUrl`（OpenAI 兼容 `baseURL`，须以 `http(s)://` 开头，默认 `""`）、`providerApiSecret`（作 `apiKey`，默认 `""`）、`model`（模型名，默认 `""`）、`reasoningEffort`（深度思考强度，`""` / `low` / `medium` / `high`，默认 `""`）、`explanationMaxTokens`（解读最大输出 token，正整数，默认 `4096`）、`enabled`（是否参与候选池，默认 `true`）、`serveWeight`（加权随机权重，默认 `100`，运行时夹逼到 `[1,100]`）与 `_extra`（合并进请求体的扩展对象，默认 `{}`）。模板 MUST 不含 `id` 字段；`id` 仅在经 UI 保存时由 `uuid()` 现生成，而回退逻辑以 `id` 为键。

#### Scenario: 首次运行复制模板

- **WHEN** 用户首次运行、用户目录尚无 `llm.json`
- **THEN** 系统把单元素数组模板复制到用户配置目录，元素各字段取上述默认值（`reasoningEffort` 为空串、`explanationMaxTokens` 为 4096、`_extra` 为空对象）

#### Scenario: 手工直编的单模型缺少 id

- **WHEN** 用户手工直编、从未经 UI 保存的单模型配置里 `id` 为 `undefined`
- **THEN** 首轮 `blockModelSet.has(undefined)` 为假仍可用，一旦失败 `blockModelSet.add(undefined)` 即将其拉黑，循环随即以 `CANNOT_FIND_A_USABLE_MODEL` 终止

#### Scenario: 深度思考强度保存与回显

- **WHEN** 用户在 LLM 配置窗口选择「深度思考强度」并保存
- **THEN** `llm.json` 对应条目 MUST 写入 `reasoningEffort`，再次打开窗口 MUST 回显该选择
- **AND** 手工写入的 `_extra` MUST 在 UI 保存后保留

#### Scenario: 解读输出预算保存与回显

- **WHEN** 用户在 LLM 配置窗口设置「解读最大输出 token」并保存
- **THEN** `llm.json` 对应条目 MUST 写入 `explanationMaxTokens`，再次打开窗口 MUST 回显该值
- **AND** 旧配置缺少该字段时 SHALL 按 4096 处理

#### Scenario: DeepSeek 官网预设

- **WHEN** 用户选择由 DeepSeek 官网提供的预设
- **THEN** 「解读最大输出 token」SHALL 填为 8192
