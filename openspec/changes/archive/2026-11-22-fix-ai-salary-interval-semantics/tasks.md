## 1. 薪资口径

- [x] 1.1 在 `llm-job-filter.mjs` 新增 `SALARY_MATCH_RULE_TEXT`（区间相交、端点闭合、40K以上 vs 20-40K 示例、年包折算、不跨计薪方式比较、解析不出区间不判不符）；验证：`llm-job-filter.test.mjs` 断言常量包含 `区间相交` / `20-40K` / `端点` / `年包`
- [x] 1.2 列表 `buildListFilterMessages` 与详情 `buildDetailFilterMessages` 的 system 都接入同一常量；验证：两条 prompt 构造用例分别断言 `messages[0].content` 包含 `SALARY_MATCH_RULE_TEXT`

## 2. 缓存失效

- [x] 2.1 在 `llm-job-filter.mjs` 新增 `LLM_FILTER_PROMPT_VERSION = 2`，并在注释里写明「改 system 正文后必须 +1」；验证：代码审阅
- [x] 2.2 `ai-filter-verification-cache.mjs` 的缓存 key 加入 `filter-prompt-v${LLM_FILTER_PROMPT_VERSION}`；验证：`ai-filter-verification-cache.test.mjs` 与 `llm-job-filter-cache.test.mjs` 通过（57 例中的相关部分）
- [x] 2.3 在 `specs/data-persistence/spec.md` 记录「AI 验证缓存的判定口径版本」要求（ADDED）；验证：`openspec validate fix-ai-salary-interval-semantics --strict` 通过

## 3. 测试与留档

- [x] 3.1 定向单测：`llm-job-filter.test.mjs` / `ai-filter-verification-cache.test.mjs` / `llm-job-filter-cache.test.mjs` 共 57 例通过；mock 服务端 `ai-filter-verification.test.mjs` / `mock-api-plugin.test.mjs` 共 15 例通过
- [x] 3.2 重新生成 Prompt 快照 `docs/llm-prompts-verbatim.md`；验证：快照的列表 / 详情 system 小节都出现新区间规则
- [x] 3.3 在 `openspec/KNOWN-ISSUES.md` 记录 KI-35；验证：表格行与正文小节存在
- [x] 3.4 `pnpm verify:modules` 通过；验证：631 个内部引用全部可解析
- [x] 3.5 跑 `pnpm test:unit` 全量确认无回归；验证：全部通过。
  > 2026-11-22 完成：退出 Electron 后 `prebuild-install` 正常切回 node ABI。全量 196 个
  > 测试文件、2157 passed / 11 skipped；`pnpm test:coverage` 行覆盖率 85.32%（门槛 80%）。
  > 首轮全量曾有两例 daemon 真进程集成测试在 10s 超时（机器负载下的已知抖动），单独重跑
  > 与第二轮全量均通过。
