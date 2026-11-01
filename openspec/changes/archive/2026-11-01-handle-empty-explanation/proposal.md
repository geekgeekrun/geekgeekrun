## Why

用户点击「使用大模型解读筛选条件」后看到 `EMPTY_EXPLANATION`。这不是网络或配置错误：模型请求成功了，但 `choices[0].message.content` 为空。当前实现只给 2400 输出预算、不重试，也不区分“被截断”和“只返回了思考内容”，错误信息对用户不可操作。

推理模型（尤其配置了很大的公司白名单时）把预算耗在思考上，或服务商只回 `reasoning_content`，都可能触发它。此时应自动用更大的预算重试一次，并给出明确提示，而不是把原始错误码抛给用户。

## What Changes

- 解读请求的输出预算从 2400 提高到 6000；若最终回答仍为空，自动用 8000 重试一次。
- 仍为空时区分三种情况：
  - `finish_reason === 'length'`：输出被截断；
  - 只有 `reasoning_content`、没有 `content`：模型只返回了思考内容；
  - 其它空回答。
- 「筛选条件解读」窗口把这些情况转成可操作的中文提示（重试 / 换用非推理模型），而不是直接展示 `EMPTY_EXPLANATION`。
- MUST NOT 把 `reasoning_content` 当作解读结果。
- 补组件单测（三种错误映射）与主进程逻辑说明；不改变只读语义。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 「使用大模型解读当前筛选条件」补充空最终回答的自动重试、预算提升与可操作错误提示。

## Impact

- `packages/ui/src/main/features/filter-authoring/ipc.ts`：预算、重试、错误分类。
- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`：错误提示映射。
- 组件单测 `FilterExplanationDialog.test.ts`。
