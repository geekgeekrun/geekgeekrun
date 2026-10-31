## 1. 提示词与纯函数

- [ ] 1.1 新增 `filter-explainer.mjs`：字段白名单、规范化、字段含义、匹配过程、`buildFilterExplanationMessages`；单测覆盖白名单/公司字符串转数组/空条件/提示词包含匹配流程与防注入说明。验证：`pnpm exec vitest run packages/geek-auto-start-chat-with-boss/filter-explainer.test.mjs` 通过

## 2. IPC 与 UI

- [ ] 2.1 `filter-authoring` IPC 新增 `explain-filters`，复用 `llm.json` 与 `completes()`；未配置模型抛 `LLM_CONFIG_MISSING`，空响应报错。验证：typecheck/模块解析通过
- [ ] 2.2 preload 与类型声明新增 `explainFilters`。验证：`pnpm --filter geekgeekrun-ui typecheck` 无新增类型错误
- [ ] 2.3 新增 `FilterExplanationDialog.vue`：打开即请求、loading/错误/重试、纯文本结果、只读；`PromptAuthoringPanel.vue` rule 工具栏加入「使用大模型解读筛选条件」。验证：组件测试通过
- [ ] 2.4 单测覆盖：请求载荷为白名单且不含凭据、成功渲染、失败提示与重试、无模型时拉起 `llm-config`。验证：`FilterExplanationDialog.test.ts`、`PromptAuthoringPanel.test.ts` 通过

## 3. E2E 与验收

- [ ] 3.1 E2E：配置页点击按钮 → 弹窗可见并展示 mock 解读；断言 IPC 载荷包含筛选字段且不含 `dingtalkRobotAccessToken`。验证：`auto-chat-config.spec.ts` 通过
- [ ] 3.2 全量单测与覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 3.3 `openspec validate add-filter-explanation --strict` 通过
