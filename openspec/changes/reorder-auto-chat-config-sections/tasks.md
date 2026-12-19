## 1. 调整配置页卡片顺序

- [x] 1.1 在 `GeekAutoStartChatWithBoss/index.vue` 中把三张 `el-card.config-section` 重排为「筛选条件 → 搜索条件 → 摸鱼模式」。
      —— 移动模板节点，卡片内部结构与样式不变；卡片间的注释块保留在原位。
- [x] 1.2 把搜索条件 Card 中「自动组合下方设置的筛选条件」改为「自动组合上方设置的筛选条件」。
      —— `index.vue` 的 tooltip 文案。

## 2. 测试与验收

- [x] 2.1 更新 `e2e/auto-chat-config.spec.ts` 的卡片顺序断言：筛选条件 Card 在前、搜索条件 Card 居中、摸鱼模式 Card 在最后。
      —— 「页面布局」用例断言 `filterIndex < sourceIndex < sageTimeIndex`，并同步更新用例名。
- [x] 2.2 运行 `openspec validate reorder-auto-chat-config-sections --strict`。
      —— 通过。
- [x] 2.3 运行相关构建与目标 E2E 用例。
      —— devbox 上 `pnpm verify` 通过；`build:unpack` 成功；目标 E2E
      「页面布局：卡片按筛选→搜索→摸鱼排列…」1 例通过（首次运行遇守护进程拉起失败，重跑通过），
      「屏蔽公司正则 + 摸鱼模式开关：仅保存写盘并回显」1 例通过。
