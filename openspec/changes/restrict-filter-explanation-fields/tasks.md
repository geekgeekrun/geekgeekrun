## 1. 载荷与提示词

- [ ] 1.1 `filter-explainer.mjs` 白名单移除 `jobFilterMatchType`/`jobFilterLlmPrompt`，提示词删除 AI 模式说明；单测断言这两个键不进入载荷与消息。验证：`filter-explainer.test.mjs` 通过
- [ ] 1.2 弹窗增加解读范围说明。验证：组件测试/E2E 文案断言通过

## 2. 验收

- [ ] 2.1 更新 E2E：载荷/展示中不含 `jobFilterMatchType`、`jobFilterLlmPrompt`
- [ ] 2.2 全量单测与覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 2.3 `openspec validate restrict-filter-explanation-fields --strict` 通过
