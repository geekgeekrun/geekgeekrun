## Context

解读请求在主进程调用 `completes()`，等整段返回后由 `ipcMain.handle` 一次性回给渲染层。长回答与推理模型的思考过程会让用户长时间只看到 loading。OpenAI SDK 支持 `stream: true`，DeepSeek/Qwen 的流式 chunk 会分别给出 `delta.reasoning_content` 与 `delta.content`。

## Goals / Non-Goals

- Goals：思考与正文边生成边展示；请求仍只有一次；最终结果、预算与错误语义不变。
- Non-Goals：不为岗位筛选、Prompt→正则、催单改成流式；不做打字机动画或自动滚动。

## Decisions

### D1 · 共用 buildChatParams

把 `completes` 里的参数适配抽成 `buildChatParams`，`completesStream` 复用后追加 `stream: true`。这样普通模型、OpenAI 推理、DeepSeek 推理、`reasoning_effort`、`_extra` 的规则只有一份。

### D2 · IPC 增量事件带 requestId

`ipcMain.handle` 的 `event.sender` 只把增量发给发起请求的窗口：

```text
filter-authoring:explain-filters-chunk
{ requestId, type: 'reasoning' | 'content', delta }
```

渲染层每次请求生成新 `requestId`，只接收匹配的 chunk；重试/重开时旧请求的迟到 chunk 自动丢弃。最终 invoke 返回值仍然包含完整 `explanation` 与 `reasoning`，用于兜底和覆盖。

### D3 · 弹窗增量渲染

- 订阅 `onExplainFiltersChunk`，按类型追加到 `reasoning` / `explanation`。
- `v-loading` 只在“请求中且尚未收到任何增量”时显示；首个 chunk 到达即展示内容。
- 最终结果覆盖拼接内容，避免丢失尾块或重复。
- 全部按 `{{ }}` 纯文本渲染，不使用 `v-html`。
- 弹窗卸载时取消订阅；不改预算、不自动重试。

## Risks / Trade-offs

- 不同服务商的 reasoning 增量字段可能是 `reasoning_content` 或 `reasoning`，两者都兼容；不返回推理时只流正文。
- 流式中途失败：invoke 会 reject，弹窗展示错误与重试；已展示的部分内容不写入任何配置。
- 没有自动滚动；超长内容仍由原有 `max-height` 滚动条控制。
