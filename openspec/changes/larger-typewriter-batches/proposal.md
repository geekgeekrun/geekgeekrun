## Why

每 0.1 秒只上屏 5-20 字仍显得偏慢，长解读的队列持续堆积、等待感明显。用户希望每次上屏 50-150 字，在保持打字机节奏的同时更快追平流式输出。

## What Changes

- 上屏数量：每 0.1 秒随机 5-20 字 → 每 0.1 秒随机 50-150 字（含 50 与 150）。
- 周期、顺序上屏、光标、空态显示时机、最终结果对账、失败清空与滚动跟随规则均不变。
- 更新组件单测的字数与节奏断言；不重跑 E2E（仅每批字数变化）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 顺序打字机每批上屏字数调整为 50-150。

## Impact

- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`
- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.test.ts`
