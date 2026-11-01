## 1. 流式封装与 IPC

- [ ] 1.1 `gpt-request.mjs` 抽取 `buildChatParams`，新增 `completesStream`（stream: true、reasoning/content 增量、finishReason）；补单测
- [ ] 1.2 `onExplainFilters` 改用 `completesStream`，通过 `explain-filters-chunk` 发送带 requestId 的增量；最终返回值不变
- [ ] 1.3 preload 暴露 `onExplainFiltersChunk` 与 requestId 参数，类型同步

## 2. 界面

- [ ] 2.1 解读弹窗订阅增量、实时追加思考/正文；首个增量后移除全屏 loading；最终结果覆盖
- [ ] 2.2 组件测试：增量追加、requestId 过滤、卸载取消订阅
- [ ] 2.3 E2E：主进程发送增量后、最终返回前，弹窗先显示流式内容

## 3. 验收

- [ ] 3.1 全量单测、覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 3.2 `build:unpack` 后跑 `auto-chat-config.spec.ts`
- [ ] 3.3 `openspec validate stream-filter-explanation --strict` 通过
