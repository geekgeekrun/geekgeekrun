## ADDED Requirements

### Requirement: 推理过程的提取

系统 SHALL 提供 `extractReasoningContent(completion)`，从 `choices[0].message` 中依次尝试 `reasoning_content`、`reasoning`、`reasoning_details[].text`，返回 trim 后的纯文本；都没有时 MUST 返回空字符串。该函数 MUST NOT 读取或替代 `content`，推理过程不得参与业务判定。

#### Scenario: DeepSeek/Qwen 的 reasoning_content

- **WHEN** `message.reasoning_content` 是非空字符串
- **THEN** 返回该字符串（去除首尾空白）

#### Scenario: OpenRouter 的 reasoning

- **WHEN** 没有 `reasoning_content`，但 `message.reasoning` 是非空字符串
- **THEN** 返回该字符串

#### Scenario: reasoning_details 数组

- **WHEN** 前两者缺失，`message.reasoning_details` 是含 `text` 的数组
- **THEN** 按顺序拼接各段 `text` 返回

#### Scenario: 没有推理内容

- **WHEN** 三个字段都缺失或为空
- **THEN** MUST 返回空字符串，调用方据此隐藏查看入口
