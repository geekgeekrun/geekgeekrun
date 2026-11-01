## 1. 推理内容透传

- [ ] 1.1 `gpt-request.mjs` 新增 `extractReasoningContent`（reasoning_content / reasoning / reasoning_details），补单测：三种字段、空白、缺失
- [ ] 1.2 `generate-rules` / `explain-filters` IPC 返回 `reasoning`，preload 类型同步

## 2. 界面

- [ ] 2.1 规则预览底部左侧新增「查看深度思考」tooltip，仅 reasoning 非空时显示；内容限宽限高可滚动
- [ ] 2.2 筛选条件解读顶部新增灰色引用块展示 reasoning，仅非空时显示
- [ ] 2.3 组件单测：有/无 reasoning 两种状态；E2E：hover 出 tooltip、解读弹窗显示引用块

## 3. 验收

- [ ] 3.1 全量单测、覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 3.2 `build:unpack` 后跑 `auto-chat-config.spec.ts`
- [ ] 3.3 `openspec validate show-reasoning-content --strict` 通过
