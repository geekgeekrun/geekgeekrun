## MODIFIED Requirements

### Requirement: LLM 配置窗口与模拟测试窗口

系统 SHALL 在主进程提供两个 LLM 相关的 `BrowserWindow` 工厂。`createLlmConfigWindow()` MUST 创建 576×410、不可缩放的子窗加载 `#/llmConfig`，以模块级单例保存并在 `closed` 时置空；由 IPC `llm-config` 打开，保存时现场注册 `save-llm-config` 并以 `writeConfigFile('llm.json', configToSave)` 落盘关窗，另有 `check-if-llm-config-list-valid` 做保存前校验（数组非空、每个 `providerCompleteApiUrl` 匹配 `^http(s)?://`、多于一个时至少一个 `enabled`）。`createReadNoReplyReminderLlmMockWindow()` MUST 创建 600×800 的子窗加载 `#/readNoReplyReminderLlmMock`，把 `autoReminderConfig` 逐键拼进 URL `searchParams`；由 IPC `test-llm-config-effect` 打开并现场注册仅在此窗生命周期内有效的 `request-llm-for-test`（以 `RequestSceneEnum.testing` 复用同一条回退链路）与 `get-llm-config-for-test`（回读 `llm.json`），窗口 `closed` 时两者被 `removeHandler`。

自本变更起，这两个窗口的**模态属性取决于是否存在父窗口**：随主窗口打开时保持模态子窗行为，作为独立模式启动时以独立窗口呈现（见 `standalone-ui-modes`）。窗口尺寸、校验规则、回退链路复用与 handler 注销时机均不变。

#### Scenario: 打开并保存配置窗口

- **WHEN** 用户经 IPC `llm-config` 打开配置窗
- **THEN** 系统创建加载 `#/llmConfig` 的单例子窗
- **WHEN** 渲染层提交配置且通过 `check-if-llm-config-list-valid` 校验
- **THEN** 系统以 `writeConfigFile('llm.json', ...)` 落盘并关闭窗口

#### Scenario: 保存前校验拦截非法配置

- **WHEN** 待保存的配置数组为空、某个 `providerCompleteApiUrl` 不匹配 `^http(s)?://`、或多于一个候选却无任何 `enabled`
- **THEN** `check-if-llm-config-list-valid` 判定不通过，阻止保存

#### Scenario: 模拟测试复用回退链路

- **WHEN** 用户经 IPC `test-llm-config-effect` 打开模拟测试窗并触发 `request-llm-for-test`
- **THEN** 系统以 `RequestSceneEnum.testing` 调 `requestNewMessageContent`，复用与已读不回相同的多模型加权随机与故障回退链路，并同样落一条用量记录
- **WHEN** 该窗口关闭
- **THEN** `request-llm-for-test` 与 `get-llm-config-for-test` 两个 handler 被 `removeHandler`

#### Scenario: 独立模式下无父窗口

- **WHEN** 以独立模式启动 LLM 配置或模拟测试界面
- **THEN** 窗口 SHALL 成功创建并以独立窗口呈现，保存与校验行为 SHALL 与随主窗口打开时一致
