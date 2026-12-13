## ADDED Requirements

### Requirement: 大模型配置窗口逐条连接测试

系统 SHALL 在 `#/llmConfig` 的每个模型条目左侧操作列提供独立的「测试连接」按钮，位置在删除按钮之后；只有一个条目时也 MUST 展示。按钮 MUST 有可访问名称，并通过悬停提示说明用途。

- 点击测试 MUST 使用该条目当前表单值（Base URL、model、API Secret、推理强度、`_extra`）发起一次真实连接测试，MUST NOT 保存 `llm.json`、MUST NOT 关闭窗口。
- 测试逻辑 MUST 与向导的「测试连接」共用同一实现（`testLlmConnection`）：校验 http(s) URL 与 model、30 秒超时、识别只返回推理内容的情况。
- 成功/失败结果 MUST 在条目内（Base URL 下方）展示，同时 MUST 通过消息提示告知用户；失败 MUST NOT 阻止继续编辑或保存。
- 测试进行中 MUST 只对当前条目显示 loading，并临时禁用其它条目的测试按钮；结束后恢复。
- 主进程 MUST 在配置窗口生命周期内注册 `llm-config:test` handler，并在窗口关闭或 IPC 注销时移除。

#### Scenario: 单条目也能测试

- **WHEN** `llm.json` 只有一个模型条目，用户打开大模型配置窗口
- **THEN** 该条目左侧 MUST 展示「测试连接」按钮

#### Scenario: 测试成功展示结果

- **WHEN** 用户填写合法 Base URL 与 model 后点击测试，服务商返回正常内容
- **THEN** 条目内和消息提示 MUST 展示「连接成功：……」；窗口保持打开，`llm.json` 不变

#### Scenario: 测试失败可继续修改

- **WHEN** 测试因网络、鉴权或模型名错误失败
- **THEN** 条目内和消息提示 MUST 展示失败原因；用户仍可修改表单或点击「确定」保存

#### Scenario: 测试不写盘

- **WHEN** 用户点击测试后直接关闭窗口或点击「取消」
- **THEN** `llm.json` MUST 保持原样

### Requirement: 推理模型预置输出预算与截断提示

deepseek-reasoner（DeepSeek-R1）预设的「解读最大输出 token」MUST 为 32768：推理模型的思考过程计入 `max_tokens`，8192 会让列表判定的分类输出中途截断。

- AI 职位筛选请求到 `finish_reason === 'length'` 的响应时 MUST 视为输出被截断，最终错误信息 MUST 提示「调大『解读最大输出 token』或减少『每次分析职位数』」。
- 列表判定结果解析出合法 JSON 但缺少 `match`/`mismatch`/`unknown` 数组时（含截断后只抠出内层记录对象的情况），错误信息 MUST 同样携带上述指引，MUST NOT 静默把整批职位降级为 unknown。

#### Scenario: 截断响应给出可操作提示

- **WHEN** 模型响应 `finish_reason` 为 `length`，或解析出的 JSON 缺少分类数组
- **THEN** 重试仍失败后弹出的「AI 职位筛选失败，任务已停止」详情里 MUST 包含减少「每次分析职位数」或调大「解读最大输出 token」的指引
