## 1. 调整配置页卡片顺序

- [ ] 1.1 在 `GeekAutoStartChatWithBoss/index.vue` 中把三张 `el-card.config-section` 重排为「筛选条件 → 搜索条件 → 摸鱼模式」。
- [ ] 1.2 把搜索条件 Card 中「自动组合下方设置的筛选条件」改为「自动组合上方设置的筛选条件」。

## 2. 测试与验收

- [ ] 2.1 更新 `e2e/auto-chat-config.spec.ts` 的卡片顺序断言：筛选条件 Card 在前、搜索条件 Card 居中、摸鱼模式 Card 在最后。
- [ ] 2.2 运行 `openspec validate reorder-auto-chat-config-sections --strict`。
- [ ] 2.3 运行相关构建与目标 E2E 用例。
