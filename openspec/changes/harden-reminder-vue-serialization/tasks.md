## 1. 映射与类型

- [ ] 1.1 为 userInfo、boss、message、conversation、selectedFriend 定义显式字段白名单与返回类型。
- [ ] 1.2 把 `index.ts` 中五处 `page.evaluate` 改为在页面内返回白名单字面量；取不到时返回 `null`/空数组。
- [ ] 1.3 清理这些路径上的 TS2339 类型错误，不靠 `any` 掩盖。

## 2. 测试

- [ ] 2.1 映射函数单测：完整输入、缺字段、含额外字段、Vue 响应式形状均只输出白名单字段。
- [ ] 2.2 本地 HTML fixture + Playwright 测试：`evaluate` 返回值可 JSON 序列化，无函数/循环引用。
- [ ] 2.3 运行提醒流程相关单测与 `pnpm --filter geekgeekrun-ui typecheck`。

## 3. 验收与收尾

- [ ] 3.1 真实 BOSS 多轮运行（至少经历一次外循环重启），确认提醒判定与发送行为不变、无序列化错误。
- [ ] 3.2 运行 `openspec validate harden-reminder-vue-serialization --strict`；在 `migrate-read-no-reply-reminder` 的 5.2 补复核记录。
