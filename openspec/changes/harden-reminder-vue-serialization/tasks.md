## 1. 映射与类型

- [x] 1.1 为 userInfo、boss、message、conversation、selectedFriend 定义显式字段白名单与返回类型。
      —— `types.ts` 的 `ReminderUserInfo` / `ReminderBossInfo` / `ReminderChatListItem` / `ReminderHistoryMessage` / `ReminderConversation` / `ReminderSelectedFriend`。
- [x] 1.2 把 `index.ts` 中五处 `page.evaluate` 改为在页面内返回白名单字面量；取不到时返回 `null`/空数组。
      —— 新增 `page-readers.mjs`（自包含页面函数），`index.ts` 的五类读取全部改走它。
- [x] 1.3 清理这些路径上的 TS2339 类型错误，不靠 `any` 掩盖。
      —— reminder `index.ts` 已无 TS2339；页面内 `__vue__` 是未类型化的第三方结构，只在 DOM 边界做局部断言，返回结构由 `page-readers.d.mts` 显式声明。剩余 `boss-operation.ts` 的 4 条为既有欠账，不在本变更路径。

## 2. 测试

- [x] 2.1 映射函数单测：完整输入、缺字段、含额外字段、Vue 响应式形状均只输出白名单字段。
      —— `page-readers.test.ts` 6 例，覆盖五类读取、额外字段丢弃、非数组/缺节点、JSON 往返。
- [x] 2.2 本地 HTML fixture + Playwright 测试：`evaluate` 返回值可 JSON 序列化，无函数/循环引用。
      —— `e2e/reminder-vue-serialization.spec.ts`，真实 Chromium + `page.evaluate`，1 例通过。
- [x] 2.3 运行提醒流程相关单测与 `pnpm --filter geekgeekrun-ui typecheck`。
      —— 单测 6 例、E2E 1 例通过；改动文件的 typecheck 无新增错误（全量 typecheck 仍有既有欠账）。

## 3. 验收与收尾

- [ ] 3.1 真实 BOSS 多轮运行（至少经历一次外循环重启），确认提醒判定与发送行为不变、无序列化错误。
      —— 仍未执行：需要真实 BOSS 账号与会话，本轮只做了本地 fixture 与页面函数单测。
      2026-11-22 用户明确「BOSS 已读不回暂不验证」，保留为未完成，不勾选、不豁免。
      2026-11-27 用户再次确认暂缓验收；恢复时按原步骤执行，通过后勾选并归档。
- [x] 3.2 运行 `openspec validate harden-reminder-vue-serialization --strict`；在 `migrate-read-no-reply-reminder` 的 5.2 补复核记录。
      —— validate 通过；归档 5.2 已补记。
