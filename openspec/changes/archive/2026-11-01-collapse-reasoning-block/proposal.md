## Why

「筛选条件解读」顶部的深度思考内容可能很长，展开时会占满弹窗、把正式解读挤到下面。用户需要能把它折叠起来；同时确认没有推理内容时整块不应渲染，避免留下空白条。

## What Changes

- 深度思考块由固定展开的 `<blockquote>` 改为原生 `<details>` + `<summary>`：默认展开，点击「深度思考」可折叠/展开，保留左侧灰边、浅灰底、灰色文字。
- 空值判断改为 `reasoning.trim()`：服务商返回空串或纯空白时，整个 `<details>` 不渲染。
- 规则预览的「查看深度思考」tooltip 保持原样（本次只调整解读弹窗的引用块）。
- 补组件单测与 E2E：折叠/展开、无内容不渲染。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 「展示模型深度思考」中，解读弹窗的展示改为可折叠引用块，并明确空白内容视为无内容。

## Impact

- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`
- 对应组件测试与 `e2e/auto-chat-config.spec.ts`
