## ADDED Requirements

### Requirement: 薪酬计薪方式在 Prompt 构建中的覆盖

「从当前筛选条件生成 Prompt」与 AI 匹配 Prompt 构建器 SHALL 读取 `expectSalaryTypeList` 以及各类型对应的期望区间，并在 Prompt 中写明：只投递哪些计薪方式、每种计薪方式对应的薪资范围、未勾选的计薪方式不投递。类型 `1` 继续按「月薪 K / 年包」渲染；类型 `2`-`5` MUST 使用「元/月」「元/周」「元/天」「元/时」单位，MUST NOT 把元/天、元/时写成 K 或万。未勾选任何类型时 Prompt MUST 明确说明配置无效，而不是生成「不筛选薪资」。

Prompt→正则生成器与 Prompt 生成向导 SHALL 同步支持新薪资字段：生成结果 MUST 始终包含 `expectSalaryTypeList` 与四组元区间；模型从“日薪 200 以上”“时薪 50-80”等自然语言中提取对应类型与范围；新字段 MUST 进入「显式重置」集合，应用生成结果时按生成值覆盖。Prompt 生成向导 SHALL 提供五类计薪方式勾选与各自期望范围，并把允许的计薪方式与未勾选类型不投递写进生成的 Prompt。

#### Scenario: Prompt 写明允许的计薪方式

- **WHEN** 用户勾选类型 `1` 与 `4`，类型 `1` 期望 `20-35K`，类型 `4` 期望 `1000-1200元/天`
- **THEN** 生成的 Prompt MUST 同时写明月薪 K 与元/天两种计薪方式及其范围
- **AND** MUST 说明未勾选的类型不投递

#### Scenario: 单位不混用

- **WHEN** 用户填写类型 `5` 的期望范围为 `100-500元/时`
- **THEN** Prompt MUST 写作元/时，MUST NOT 写作 `100-500K`

#### Scenario: Prompt→正则生成并重置新字段

- **WHEN** 用户输入“只要日薪 1000-1200 的前端”，并使用 Prompt→正则生成并应用规则
- **THEN** 生成结果 MUST 包含 `expectSalaryTypeList: [4]` 与 `expectSalaryDayYuanLow: 1000`、`expectSalaryDayYuanHigh: 1200`
- **AND** 应用后表单里的计薪方式与四组元范围 MUST 被生成结果覆盖（包括未生成字段回落默认值）

#### Scenario: Prompt→正则的计薪单位不混用

- **WHEN** 模型从“时薪 50-80”生成规则
- **THEN** MUST 写入 `expectSalaryTypeList` 包含 `5`，并写入 `expectSalaryHourYuanLow/High`
- **AND** MUST NOT 写成 `expectSalaryLow/High` 的 K 值

#### Scenario: Prompt 向导包含五类计薪方式

- **WHEN** 用户打开 Prompt 生成向导并进入薪资步骤
- **THEN** 向导 SHALL 提供月薪 K、元/月、元/周、元/天、元/时五组勾选与范围
- **AND** 生成的 Prompt MUST 写明允许的计薪方式与未勾选类型不投递

#### Scenario: 向导勾选与取消时范围禁用状态

- **WHEN** 用户在 Prompt 向导中勾选或取消某个计薪方式
- **THEN** 该组范围输入 MUST 在勾选时启用、取消时禁用
- **AND** 取消后薪资摘要 MUST 移除该类型，重新勾选后 MUST 恢复

#### Scenario: 向导多种计薪方式摘要

- **WHEN** 用户同时勾选元/月与元/周并分别填写范围
- **THEN** 摘要 MUST 按固定顺序写出两种计薪方式及各自范围

#### Scenario: 生成器五种类型预览与回填

- **WHEN** 生成结果包含五种计薪方式
- **THEN** 预览 MUST 展示各类型标签与数值
- **AND** 应用后表单 MUST 勾选对应类型、回填范围并随保存落盘

## MODIFIED Requirements

### Requirement: 使用大模型解读当前筛选条件（输出预算可配）

系统 SHALL 在「字符串/正则匹配」的筛选条件工具栏提供「使用大模型解读筛选条件」入口。点击后 MUST 打开「筛选条件解读」窗口，并把当前筛选条件的规范化 JSON、字段含义与本程序正则模式的匹配过程发送给用户已配置的大语言模型。

发送内容 MUST 只包含以下字段白名单：期望公司、屏蔽公司正则、工作地、薪资计薪方式白名单、月薪/年包的薪资计算方式与上下限、元/月、元/周、元/天、元/时的期望上下限、工作经验、职位名称/类型/描述正则、职位详情匹配逻辑、活跃度。MUST NOT 发送 `jobFilterMatchType`、`jobFilterLlmPrompt`、推荐流组合条件、钉钉 token、cookie、LLM 密钥或其它凭据。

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

#### Scenario: 解读包含计薪方式与按单位范围

- **WHEN** 当前表单勾选了类型 `1` 与 `4`，并分别填写了月薪 K 与元/天范围
- **THEN** 发送给模型的 JSON MUST 包含 `expectSalaryTypeList`、月薪 K 范围与元/天范围
- **AND** 字段含义 SHALL 说明两种计薪方式分别按各自单位比较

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
