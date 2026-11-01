## Why

请求结束但打字队列还没打完时，正文尚未开始上屏，弹窗会在正在打字的「深度思考」下方提前显示「没有可展示的解读结果」，像是内容丢失。同时 0.3 秒 / 5-10 字的节奏仍偏慢，希望调整为 0.1 秒 / 5-20 字。

## What Changes

- 打字节奏：每 0.3 秒随机上屏 5-10 字 → 每 0.1 秒随机上屏 5-20 字（含 5 与 20）。
- 空态文案「没有可展示的解读结果」仅在请求结束且两个打字队列都为空时展示；打字进行中（任一队列有待上屏文本）隐藏。
- 顺序上屏、光标、最终结果对账、失败清空与滚动跟随规则不变。
- 更新组件单测；不重跑 E2E（仅节奏与空态显示条件变化）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 调整顺序打字机节奏，并修正打字期间的空态文案显示时机。

## Impact

- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`
- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.test.ts`
