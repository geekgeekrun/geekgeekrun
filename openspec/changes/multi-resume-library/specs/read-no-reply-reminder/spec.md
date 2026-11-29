## ADDED Requirements

### Requirement: 启动前使用启用简历的有效性校验

在「已读不回自动复聊」页触发需要大模型生成内容的入口时（「开始提醒」且开场白或跟进话术任一选择「由大语言模型生成」，或「使用当前配置模拟已读不回自动复聊过程」），界面 SHALL 在启动 worker / 打开模拟窗口之前校验**所有已启用简历**（`resumes.json` 中 `enabled !== false` 的条目）：至少一份启用简历通过有效性判定（content 存在、第一条工作经历公司名称非空、第一条项目经历项目名称非空）。

启用池为空或没有任何有效启用简历时，系统 MUST 阻止本次启动，并弹出引导确认框：没有启用任何简历时提示「没有启用任何简历；您需要在简历维护中启用至少一份简历」，否则提示「简历内容无效；您需要编辑一下您的简历」。确认 SHALL 打开简历维护窗口，取消 SHALL 仅关闭对话框；两条分支下本次运行 MUST NOT 自动继续——用户修复后须重新点击入口。选择纯固定文案 / 盼回复表情时 MUST NOT 校验简历。

该页 SHALL 展示所有启用简历的别名（没有启用时显示「未启用」）与第一份启用简历的期望职位，并提示简历维护入口位于「全局设置 → 简历维护」；页面 MUST NOT 提供独立的编辑简历入口。

#### Scenario: 开始提醒时启用简历无效

- **WHEN** 开场白或跟进话术选择大模型生成，且唯一启用的简历缺少第一条工作经历的公司名称
- **THEN** 系统 MUST 弹出简历无效确认框，且 MUST NOT 启动 worker
- **AND** 用户点击「好的，去编辑我的简历」后 SHALL 打开简历维护窗口，运行仍不会自动继续

#### Scenario: 没有启用任何简历

- **WHEN** 所有简历的启用开关都关闭，用户点击「开始提醒」或模拟测试
- **THEN** 系统 MUST 弹出「没有启用任何简历」确认框，且 MUST NOT 启动
- **AND** 确认后 SHALL 打开简历维护窗口

#### Scenario: 取消无效提示

- **WHEN** 简历无效确认框弹出后用户点击取消
- **THEN** 对话框 SHALL 关闭，页面保持不变，MUST NOT 启动 worker

#### Scenario: 模拟测试同样校验

- **WHEN** 用户点击「使用当前配置模拟已读不回自动复聊过程」且启用简历池没有有效简历
- **THEN** 系统 MUST 弹出同一确认框，且 MUST NOT 打开模拟窗口

#### Scenario: 纯固定文案不校验简历

- **WHEN** 开场白与跟进话术都未选择大模型生成，用户点击「开始提醒」
- **THEN** 系统 MUST NOT 因简历缺失而阻止启动

### Requirement: 页面展示启用简历摘要

「已读不回自动复聊」页 SHALL 展示当前所有已启用简历的别名与默认启用简历的期望职位；没有启用简历时 SHALL 显示「未启用」并提示前往简历维护，MUST NOT 显示被关闭简历的内容。

#### Scenario: 展示启用简历

- **WHEN** 启用「简历1」「简历2」两份简历，第一份启用简历填写了期望职位「前端工程师」
- **THEN** 页面 SHALL 显示「简历1、简历2」与「当前简历中填写的期望职位：前端工程师」

#### Scenario: 没有启用简历时显示占位

- **WHEN** 所有简历都被关闭
- **THEN** 页面 SHALL 显示「当前使用简历：未启用」，期望职位显示「-」，并提示前往「全局设置 → 简历维护」

## MODIFIED Requirements

### Requirement: 复聊内容生成的开场与复聊双路径及表情/LLM 回退策略

闸门放行后，流程 SHALL 先计算 `messageList`（历史中 `bizType!==101` 的我方消息取末尾 `recentMessageQuantityForLlm` 条），并据其是否为空分为「首次开场」与「已聊过复聊」两条路径。开场路径按 `openContentSource` 选择发送常量文案或 LLM 生成（LLM 出错回退发 `constantOpenContent`）；复聊路径按 `rechatContentSource` 选择发盼回复表情或 LLM 生成，LLM 出错时再按 `rechatLlmFallback` 决定回退发表情或抛错退出。发盼回复表情 MUST 通过模拟点击（表情入口 → 第 3 个表情分类 → `title=盼回复` 表情图）实现；LLM 内容 MUST 由 `requestNewMessageContent` 组装 `system`（简历 markdown 模板，占位符 `__REPLACE_REAL_RESUME_HERE__` 替换为**所有已启用简历**的 LLM 投影——按 `# 简历：别名` 分节拼接，不含联系方式等个人信息）+ `user`（开场模板）+ 历史我方消息 few-shot 去重上下文生成，模型经 `pickLlmConfigFromList` 按 `serveWeight` 加权随机从 `llm.json` 选取、失败换模、全灭抛 `CANNOT_FIND_A_USABLE_MODEL`。

启用简历指 `resumes.json` 中 `enabled !== false` 的条目；缺少有效启用简历时 MUST NOT 启动（见「启动前使用启用简历的有效性校验」）。被关闭的简历 MUST NOT 出现在提示词中。

#### Scenario: 首次开场且配置为常量文案

- **WHEN** `messageList` 为空且 `openContentSource === CONSTANT_CONTENT`
- **THEN** 直接 `sendMessage(constantOpenContent)` 发送常量开场白

#### Scenario: 复聊 LLM 生成失败按回退策略处理

- **WHEN** `messageList` 非空、`rechatContentSource === GEMINI_WITH_CHAT_CONTEXT` 且 `getGptContent` 抛错
- **THEN** 若 `rechatLlmFallback === SEND_LOOK_FORWARD_EMOTION` 则回退发盼回复表情
- **AND** 若 `rechatLlmFallback === EXIT_REMINDER_PROGRAM` 则 `throw err` 让流程退出

#### Scenario: 全部模型不可用

- **WHEN** LLM 请求逐个失败并把模型加入 `blockModelSet` 直至无可用模型
- **THEN** 抛 `CANNOT_FIND_A_USABLE_MODEL`，上层映射为退出码 `LLM_UNAVAILABLE=86`

#### Scenario: 使用所有启用简历生成内容

- **WHEN** 简历库中启用「简历1」「简历2」，关闭「简历3」
- **THEN** 提示词中 `__REPLACE_REAL_RESUME_HERE__` MUST 被替换为「简历1」「简历2」的 LLM 投影
- **AND** MUST NOT 包含「简历3」的内容
