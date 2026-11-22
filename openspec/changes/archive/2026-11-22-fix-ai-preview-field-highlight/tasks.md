## 1. AI 字段高亮

- [x] 1.1 在 `packages/mock-boss-site/src/utils/filter-highlight.mjs` 新增
  `aiDecisionFieldMatches(state)`：详情阶段 match 返回城市/薪资/经验/活跃度/职位名称/职位类型
  为 `true`、职位描述为 `null`；mismatch 只把 `reasonType` 指向的字段置 `false`、其余 `null`；
  列表阶段 match、unknown、无判定全部 `null`；公司字段不覆盖。验证：新增单测 6 例通过
- [x] 1.2 `PageJobsMain.vue` 的 `fieldMatchesOf(job)` 在 AI 模式下合并
  `aiDecisionFieldMatches(aiStateFor(job))`；`highlightJobName` / `highlightJobType` 在 AI 模式
  改用 `highlightWhole`，不再按正则找片段；验证：单测 + `vite build` 通过
- [x] 1.3 `JobDetail.vue` 增加 `aiMode` prop（父组件传 `aiMode`），`fieldMatches` 在 AI 模式下
  同样合并 AI 覆盖值；`highlightJobName` / `highlightDescription` 在 AI 模式改用
  `highlightWhole`；验证：单测 + `vite build` 通过
- [x] 1.4 公司白/黑名单高亮保持原样（`highlightCompany` 不受影响）；验证：单测断言通过时
  返回值不含 `companyAllow` / `companyBlock`

## 2. 回归与留档

- [x] 2.1 新增 `packages/mock-boss-site/src/utils/filter-highlight.test.mjs`：覆盖详情 match /
  mismatch（salary、city、experience、active、jobDetail）/ 列表 match / unknown / 无判定 /
  公司字段不被覆盖；验证：定向 vitest 6 例通过
- [x] 2.2 在 `openspec/KNOWN-ISSUES.md` 记录 KI-47；验证：表格行与正文小节存在
- [x] 2.3 `openspec validate fix-ai-preview-field-highlight --strict` 通过
- [x] 2.4 跑 mock 站相关单测与 `pnpm verify:modules`；验证：服务端 22 例通过、637 个内部引用
  全部可解析、`pnpm --filter mock-boss-site build` 成功
