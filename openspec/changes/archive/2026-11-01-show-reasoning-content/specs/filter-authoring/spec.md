## ADDED Requirements

### Requirement: 展示模型深度思考

当 AI 调用返回推理内容时，界面 SHALL 提供只读的查看入口：

- 「生成的正则/字符串预览」底部左侧 SHALL 显示「查看深度思考」信息提示，悬停后展示推理内容；
- 「筛选条件解读」顶部 SHALL 以 Markdown 引用样式（左侧灰边、灰色文字、浅色底）展示推理内容，再展示正式解读。

推理内容 MUST 按纯文本渲染，MUST NOT 通过 `v-html` 或 HTML 注入执行；MUST NOT 写入表单、`boss.json`、历史/收藏或数据库。推理内容为空或服务商未返回时，上述入口 MUST 完全隐藏，不得显示空提示。

#### Scenario: 规则预览查看深度思考

- **WHEN** Prompt→正则返回了推理内容并打开「生成的正则/字符串预览」
- **THEN** 底部左侧 SHALL 显示「查看深度思考」
- **AND** 悬停后 SHALL 展示推理内容，内容超长时可滚动

#### Scenario: 解读弹窗展示深度思考

- **WHEN** 筛选条件解读返回了推理内容
- **THEN** 弹窗顶部 SHALL 用灰色引用块展示推理内容
- **AND** 正式解读 SHALL 展示在引用块下方

#### Scenario: 没有推理内容时隐藏

- **WHEN** 服务商没有返回推理内容
- **THEN** 规则预览 MUST NOT 显示「查看深度思考」
- **AND** 解读弹窗 MUST NOT 渲染空的引用块

#### Scenario: 深度思考只读

- **WHEN** 用户查看推理内容后关闭弹窗
- **THEN** 表单、`boss.json`、历史/收藏与数据库 MUST 保持不变
