## Why

流式增量到达的速度远高于人的阅读速度，解读内容会成段跳出来，长回答尤其明显；模型输出结束后还会突然补上剩余文字。用户希望像打字机一样按固定节奏上屏：每秒一次性放出 10-20 个字，队列空了就等，请求结束后把剩下的字继续打完。

## What Changes

- 「深度思考」与解读正文分别维护打字队列：
  - 流式增量先进入对应队列，不直接一次性写进展示文本；
  - 每秒执行一次上屏，每个非空队列随机取出 10-20 个字追加到该区域；
  - 两个队列独立上屏。
- 队列已清空但请求未结束时保持等待，后续增量到达后在下一个周期继续上屏。
- 请求结束但队列仍有文本时，继续按同一节奏上屏直到清空，不丢弃剩余文本。
- 最终返回值仍是权威内容：以已展示文本为前缀时只把剩余部分放入队列；不一致时整段替换并清空队列。请求失败时清空队列，不继续上屏。
- 光标语义改为“正在打字或等待文本”：队列非空，或请求仍在进行且该区域是最近接收增量的区域；请求结束且队列清空后隐藏。
- 调整组件单测（假定时器 + 固定随机数）与配置页 E2E。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 解读流式输出改为打字机队列上屏，并更新光标显示条件。

## Impact

- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`
- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.test.ts`
- `e2e/auto-chat-config.spec.ts`
