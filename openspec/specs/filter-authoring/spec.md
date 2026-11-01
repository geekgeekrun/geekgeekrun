# filter-authoring Specification

## Purpose
帮助用户理解、生成与验证职位筛选条件：把表单条件解释成自然语言、在正则与 Prompt 之间互转，并在真正开聊前用只读测试验证匹配结果。

## Requirements

### Requirement: 展示模型深度思考

当 AI 调用返回推理内容时，界面 SHALL 提供只读的查看入口：

- 「生成的正则/字符串预览」底部左侧 SHALL 显示「查看深度思考」信息提示，悬停后展示推理内容；
- 「筛选条件解读」顶部 SHALL 以可折叠的灰色引用块（原生 `<details>` / `<summary>`）展示推理内容，默认展开，点击「深度思考」可折叠，再展示正式解读。

推理内容 MUST 按纯文本渲染，MUST NOT 通过 `v-html` 或 HTML 注入执行；MUST NOT 写入表单、`boss.json`、历史/收藏或数据库。推理内容为空字符串、纯空白或服务商未返回时，上述入口 MUST 完全隐藏，不得渲染空白引用块或空提示。

#### Scenario: 规则预览查看深度思考

- **WHEN** Prompt→正则返回了推理内容并打开「生成的正则/字符串预览」
- **THEN** 底部左侧 SHALL 显示「查看深度思考」
- **AND** 悬停后 SHALL 展示推理内容，内容超长时可滚动

#### Scenario: 解读弹窗展示深度思考

- **WHEN** 筛选条件解读返回了推理内容
- **THEN** 弹窗顶部 SHALL 用灰色引用块展示推理内容
- **AND** 正式解读 SHALL 展示在引用块下方

#### Scenario: 深度思考可折叠

- **WHEN** 用户在解读弹窗点击「深度思考」摘要
- **THEN** 推理内容 SHALL 折叠隐藏，只保留摘要
- **AND** 再次点击 SHALL 重新展开

#### Scenario: 没有推理内容时隐藏

- **WHEN** 服务商没有返回推理内容，或返回的只有空白字符
- **THEN** 规则预览 MUST NOT 显示「查看深度思考」
- **AND** 解读弹窗 MUST NOT 渲染空的引用块

#### Scenario: 深度思考只读

- **WHEN** 用户查看或折叠推理内容后关闭弹窗
- **THEN** 表单、`boss.json`、历史/收藏与数据库 MUST 保持不变

### Requirement: 使用大模型解读当前筛选条件（输出预算可配）

系统 SHALL 在「字符串/正则匹配」的筛选条件工具栏提供「使用大模型解读筛选条件」入口。点击后 MUST 打开「筛选条件解读」窗口，并把当前筛选条件的规范化 JSON、字段含义与本程序正则模式的匹配过程发送给用户已配置的大语言模型。

发送内容 MUST 只包含以下字段白名单：期望公司、屏蔽公司正则、工作地、薪资计算方式与上下限、工作经验、职位名称/类型/描述正则、职位详情匹配逻辑、活跃度。MUST NOT 发送 `jobFilterMatchType`、`jobFilterLlmPrompt`、推荐流组合条件、钉钉 token、cookie、LLM 密钥或其它凭据。

活跃度字段含义与匹配过程 MUST 与 `isBossNotActive` 的判定一致：滑块从「半年前活跃」到所选档位（含所选档位本身）的整个选中区间都判为不活跃、不匹配；只有比所选档位更新的档位才匹配；无法解析活跃度时按最不活跃处理，因此也不匹配。提示词 MUST 用项目档位名（如「2月内活跃」「本月活跃」）说明，MUST NOT 使用「低于第 N 档」这类内部编号。

模型输出 MUST 按章节说明：当前条件总览、逐字段含义、可能匹配的职位示例、可能不匹配的职位示例及原因、边界与注意事项。示例职位 MUST 明确为模型根据条件构造的说明性例子，不得冒充实时职位。解释结果 MUST 以纯文本展示，MUST NOT 执行 HTML/Markdown 中的脚本或修改表单。

解读是只读操作：MUST NOT 修改表单字段、写入 `boss.json`/历史/收藏，或启动任何任务。未配置可用模型时 MUST 引导用户先配置，MUST NOT 静默失败；请求失败或返回为空时 MUST 展示错误并允许重试，且不得改变当前表单。

解读请求 MUST 单次发起，MUST NOT 自动重试。输出预算 MUST 取自当前模型条目的 `explanationMaxTokens`（默认 4096）。请求成功但最终 `content` 为空时，系统 MUST 区分“输出被截断”“只返回了思考内容”“空回答”，并提示用户调大「解读最大输出 token」或换用非推理模型。`reasoning_content` MUST NOT 被当作解读正文。

解读 SHALL 流式展示：模型返回的推理过程与正文增量 MUST 及时追加到「深度思考」块和解读正文，MUST NOT 等完整响应后再一次性出现。增量消息 MUST 按请求标识隔离，旧请求或其它请求的增量 MUST NOT 混入当前窗口。最终结果仍以请求返回值为准，并覆盖拼接内容。流式中途失败时 MUST 展示错误与重试入口，且 MUST NOT 修改表单或配置。

#### Scenario: 入口可见并打开解读窗口

- **WHEN** 用户位于「字符串/正则匹配」标签页
- **THEN** 工具栏 SHALL 显示「使用大模型解读筛选条件」按钮
- **AND** 点击后 SHALL 打开「筛选条件解读」窗口并开始请求模型

#### Scenario: 解读包含字段含义与匹配示例

- **WHEN** 当前表单已填写城市、薪资与职位名称正则，模型返回成功
- **THEN** 窗口 SHALL 分章节展示条件总览、逐字段解释、匹配示例与不匹配示例
- **AND** 示例 MUST 标注为说明性例子

#### Scenario: 流式展示思考与正文

- **WHEN** 模型开始返回 reasoning/content 增量
- **THEN** 「深度思考」与解读正文 SHALL 随增量实时追加
- **AND** 首个增量到达后 MUST NOT 继续用全屏 loading 遮挡
- **AND** 最终返回值 SHALL 覆盖已拼接内容

#### Scenario: 增量不串台

- **WHEN** 当前请求收到属于其它 requestId 的增量
- **THEN** 窗口 MUST 忽略该增量，不改变当前内容

#### Scenario: 请求载荷不含凭据

- **WHEN** 用户点击解读，表单中包含钉钉 token 等非筛选字段
- **THEN** 发送给模型的 JSON MUST 只包含筛选字段白名单
- **AND** MUST NOT 包含 `dingtalkRobotAccessToken`、cookie 或 LLM 配置

#### Scenario: 不发送匹配方式与 AI Prompt

- **WHEN** 表单中存在 `jobFilterMatchType` 或 `jobFilterLlmPrompt`
- **THEN** 发送给模型的 JSON MUST NOT 包含这两个字段
- **AND** 系统提示词 MUST NOT 描述 AI 匹配模式；匹配过程只解释正则模式

#### Scenario: 活跃度按选中区间含末端判定

- **WHEN** 活跃度滑块的值为 6（2月内活跃）
- **THEN** 发送给模型的字段说明 MUST 写明半年前活跃、近半年活跃、5月内活跃、4月内活跃、3月内活跃、2月内活跃都判为不活跃、不匹配
- **AND** MUST 写明至少「本月活跃」才匹配
- **AND** 该表述 MUST 与 `isBossNotActive` 的 `index <= 所选档位` 一致

#### Scenario: 未配置模型时引导配置

- **WHEN** 用户点击解读但 `llm.json` 没有可用模型
- **THEN** 系统 SHALL 拉起大语言模型配置助手
- **AND** 用户完成配置后 SHALL 重试解读；取消配置时 MUST NOT 修改表单

#### Scenario: 请求失败可重试

- **WHEN** 模型请求失败或返回为空
- **THEN** 窗口 SHALL 展示错误信息与「重试」入口
- **AND** 当前表单与已保存配置 MUST 保持不变

#### Scenario: 输出预算由模型配置决定

- **WHEN** 用户点击解读
- **THEN** 请求 MUST 使用当前模型条目的 `explanationMaxTokens`（缺省 4096）
- **AND** MUST NOT 自动用更大的预算重试

#### Scenario: 空最终回答提示调整预算

- **WHEN** 请求成功但 `content` 为空
- **THEN** 窗口 MUST 提示用户调大「解读最大输出 token」或换用非推理模型
- **AND** MUST NOT 把 `reasoning_content` 当作解读正文

#### Scenario: 解读只读

- **WHEN** 用户打开并阅读解读结果后关闭窗口
- **THEN** 表单字段、`boss.json`、历史与收藏 MUST 保持不变
- **AND** MUST NOT 启动任何自动开聊或后台任务

### Requirement: 解读流式输出的滚动跟随与输入光标

「筛选条件解读」窗口的「深度思考」与解读正文是两个各自独立的可滚动区域。流式输出期间，系统 SHALL 让正在追加内容的区域自动跟随最新内容；当用户主动向上滚动、距底部超过 40px 后，该区域 MUST 暂停自动跟随，后续增量 MUST NOT 改变其滚动位置；当用户向下滚动到距底部不超过 40px 时，SHALL 恢复自动跟随。两个区域的跟随状态 MUST 互不影响；新一轮解读请求（重试或重新打开）开始时，两个区域 SHALL 重置为跟随状态。

流式输出期间，正在接收增量的区域文本末尾 SHALL 显示一个宽度 `0.5em`、颜色 `#66c5ac`、带闪烁动画的光标；未在接收增量的区域 MUST NOT 显示光标；请求成功或失败后 MUST 隐藏所有光标。光标 MUST 为装饰性元素，MUST NOT 进入解读文本、复制内容或写入任何配置。

#### Scenario: 流式内容自动跟随底部

- **WHEN** 正文区域处于跟随状态且收到新的正文增量
- **THEN** 该区域 SHALL 滚动到底部，使最新内容可见
- **AND** 「深度思考」区域收到推理增量时 SHALL 独立地同样跟随

#### Scenario: 用户上滚后暂停跟随

- **WHEN** 用户在流式输出期间向上滚动，使距底部超过 40px
- **THEN** 后续增量 MUST NOT 改变该区域的滚动位置
- **AND** 另一个仍处于跟随状态的区域 SHALL 继续跟随

#### Scenario: 回到底部附近恢复跟随

- **WHEN** 用户向下滚动，使距底部不超过 40px
- **THEN** 后续增量 SHALL 重新把该区域滚动到底部

#### Scenario: 正在输出的区域显示光标

- **WHEN** 「深度思考」正在接收推理增量
- **THEN** 其文本末尾 SHALL 显示 `#66c5ac` 闪烁光标
- **WHEN** 正文开始接收增量
- **THEN** 光标 SHALL 移到正文末尾，「深度思考」末尾 MUST NOT 再显示光标

#### Scenario: 输出结束隐藏光标

- **WHEN** 解读请求成功返回
- **THEN** 两个区域 MUST 不再显示光标
- **AND** 最终文本 MUST 保持请求成功时的完整内容

#### Scenario: 新一轮请求重置跟随

- **WHEN** 用户重试或重新打开解读窗口
- **THEN** 两个区域 SHALL 从跟随状态重新开始
- **AND** 上一轮的文本与光标 MUST 被清空
