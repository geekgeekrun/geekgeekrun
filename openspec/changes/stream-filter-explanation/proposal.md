## Why

筛选条件解读的回答较长，当前要等模型完整返回后才一次性展示；推理模型的思考过程也可能很久。用户希望像常见聊天界面一样，边生成边展示思考和解读内容。

## What Changes

- `gpt-request.mjs` 新增 `completesStream(config, messages, options, onDelta)`：
  - 与 `completes` 共用参数适配（普通模型采样参数、推理模型预算、`_extra`）；
  - 请求体增加 `stream: true`；
  - 逐块回调 `{ type: 'reasoning' | 'content', delta }`，最终返回 `{ content, reasoning, finishReason }`。
- `filter-authoring:explain-filters` 改为流式调用；通过 `filter-authoring:explain-filters-chunk` 事件把增量发给发起请求的渲染进程，消息带 `requestId` 防止串台。
- 解读弹窗订阅增量并实时追加到「深度思考」与正文；首个增量到达后移除全屏 loading；最终 invoke 返回值仍作为权威结果覆盖拼接内容。
- 单次请求、输出预算、错误分类与重试语义保持不变。
- 补 `completesStream`、弹窗流式更新单测与配置页 E2E。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 解读改为流式展示思考与正文。
- `llm-integration`: 新增流式补全封装及其增量协议。

## Impact

- `packages/utils/gpt-request.mjs` / `.d.mts` / 单测
- `packages/ui/src/main/features/filter-authoring/ipc.ts`、preload 类型
- `FilterExplanationDialog.vue` 与组件测试
- `e2e/auto-chat-config.spec.ts`
