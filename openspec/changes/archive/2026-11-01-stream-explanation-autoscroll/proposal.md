## Why

筛选条件解读改为流式输出后，内容增长很快：「深度思考」与正文各自有固定高度，用户必须不停手动往下滚才能看到最新内容；而用户想回看前面内容时，自动滚动又会把视线拉走。同时，流式输出缺少“正在打字”的视觉提示，用户不容易判断模型是在继续生成还是已经结束。

## What Changes

- 解读弹窗的「深度思考」与正文两个滚动区域各自维护“跟随底部”状态：
  - 收到新增量并渲染后，若该区域处于跟随状态，自动滚到底部；
  - 用户主动上滚、距底部超过 40px 后暂停跟随，后续增量不改变滚动位置；
  - 用户下滚到距底部不超过 40px 时恢复跟随；
  - 两个区域互不影响；新一轮请求（重试/重开）重置为跟随状态。
- 流式输出期间，正在接收增量的区域文本末尾显示 2px 宽、青绿色 `#66c5ac`、带闪烁动画的光标：
  - 「深度思考」接收推理增量时光标在思考区末尾；
  - 正文开始接收增量后光标移到正文末尾；
  - 请求成功或失败后隐藏，不进入文本内容。
- 补组件单测（跟随、上滚暂停、回到底部恢复、光标位置与隐藏）与配置页 E2E（真实滚动与光标样式）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 解读流式展示增加滚动跟随与输入光标。

## Impact

- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.vue`
- `packages/ui/src/renderer/src/features/filter-authoring/FilterExplanationDialog.test.ts`
- `e2e/auto-chat-config.spec.ts`
