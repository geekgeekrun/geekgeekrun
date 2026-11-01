## Why

「深度思考」与正文同时按队列上屏时，两处文字一起跳，阅读注意力被分散；每秒 10-20 字的节奏也偏慢，等待感明显。用户希望先完整打完深度思考，再打正文；手速上改为每 0.3 秒上屏 5-10 字。

## What Changes

- 打字顺序改为串行：每次上屏周期只推进一个区域，优先「深度思考」；深度思考队列清空后才开始打正文；没有深度思考时直接打正文。
- 上屏节奏由「每 1 秒 10-20 字」改为「每 0.3 秒 5-10 字」（含 5 与 10）。
- 光标随串行打字移动：深度思考仍有待上屏文本时，正文即使已入队也不显示光标；深度思考队列清空后光标才移到正文。
- 最终返回值对账、请求结束后继续打完、失败清空队列、滚动跟随等既有行为不变。
- 更新组件单测的假定时器步长与字数断言；E2E 断言不变但按新节奏验证。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 打字机队列改为顺序上屏，并调整上屏节奏与光标时序。

## Impact

- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`
- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.test.ts`
- `e2e/auto-chat-config.spec.ts`（断言按新节奏复核）
