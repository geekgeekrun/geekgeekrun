## Context

`completes()` 返回完整 completion；推理过程与最终回答分属不同字段。不同服务商字段名不一致：DeepSeek/Qwen 用 `reasoning_content`，OpenRouter 常见 `reasoning`，部分网关用 `reasoning_details` 数组。

两个目标界面：

- `PromptAuthoringPanel.vue` 的「生成的正则/字符串预览」：底部是取消/应用到表单，需要新增一个不抢主操作的入口。
- `FilterExplanationDialog.vue`：正文是只读解读，顶部适合放推理内容。

## Goals / Non-Goals

- Goals：有推理内容时可查看；无内容时界面完全不变；纯文本、只读、不落盘。
- Non-Goals：不流式展示思考过程；不做 Markdown 渲染；不把推理内容作为最终回答或参与筛选。

## Decisions

### D1 · 一个提取函数兼容三种字段

`extractReasoningContent` 按 `reasoning_content` → `reasoning` → `reasoning_details[].text` 的顺序取第一个非空字符串并 trim；都不存在返回 `''`。`content` 不参与，避免把答案当思考过程。

### D2 · 规则预览用 tooltip，解读弹窗用引用块

- 规则预览底部左侧用 `el-tooltip`，触发器是信息图标 +「查看深度思考」；tooltip 内容限宽 480px、限高 50vh、可滚动、`white-space: pre-wrap`。没有推理内容时整个触发器不渲染，主按钮位置不变。
- 解读弹窗顶部用 `<blockquote>`：左侧 3px 灰边、浅灰底、灰色文字、最大高度 200px 可滚动；上方加「深度思考」小标签。正文仍在下方。

### D3 · 纯文本与只读

推理内容按 `{{ reasoning }}` 插值，不用 `v-html`；不写入表单、`boss.json`、历史/收藏或数据库。IPC 只把字符串传给渲染层，不传原始 completion（避免带出 usage/凭据类字段）。

## Risks / Trade-offs

- 推理内容可能很长：两处都限制高度并滚动，避免撑破弹窗。
- 某些服务商不返回推理内容：入口自动隐藏，不影响原有流程。
- tooltip 在 Electron 中靠 hover 触发；E2E 用真实 hover 验证，不用截图判断。
