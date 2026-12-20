## Why

自动开聊配置页当前把「摸鱼模式」放在最前，用户打开配置页先看到的是风控降速设置，而不是求职者最常调整的筛选条件。用户希望把三块内容的顺序调整为「筛选条件 → 搜索条件 → 摸鱼模式」，让打开页面后的第一屏聚焦在职位筛选上，摸鱼模式作为兜底的运行控制放在最后。

## What Changes

- 自动开聊配置页（`GeekAutoStartChatWithBoss`）的三张配置 Card 重排为：① 筛选条件（职位列表筛选条件 / 职位详情筛选条件）→ ② 搜索条件（职位来源 / BOSS 推荐筛选）→ ③ 摸鱼模式。
- 搜索条件卡片中的工具提示文案「自动组合下方设置的筛选条件」随位置变化改为「自动组合上方设置的筛选条件」，避免指向错误方向。
- 更新 E2E 断言：卡片顺序改为筛选卡片在职位来源卡片之前，并补充摸鱼模式卡片位于最后。
- 规范 `filter-authoring` 中「筛选条件页面结构」的 Card 顺序约束同步修改，去除「Card MUST 保持在职位来源卡片之后」的旧要求。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 「筛选条件页面结构」的 Card 布局顺序改为筛选条件 Card 位于最前、其后是搜索条件 Card、摸鱼模式 Card 位于最后。

## Impact

- `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue`
- `e2e/auto-chat-config.spec.ts`
- 不新增 IPC、不改配置字段与运行时行为。
