## 1. 规则生成提示词

- [x] 1.1 在 `buildRuleGenerationSystemPrompt` 增加「职位关键词 → 职业方向」一节：
      先判断职业族，再在同族内按「工作内容高度重合、可互相替代（约 90% 以上）」扩展；
      明确判断依据是工作内容而不是名称里的相同字，并写入 HR/招聘运营 vs 运营、
      产品运营 vs 产品经理、Java vs JavaScript 等反例
- [x] 1.2 新增 HR 关键词回归示例（杭州 + HR/招聘/招聘运营/人才引进），输出只含人力资源方向

## 2. 筛选条件 Prompt 与兜底

- [x] 2.1 `filter-prompt-builder.mjs` 的关键词句补一句原则：按岗位职责判断方向，
      相似到可互相替代的才算同一方向，不按相同字扩展
- [x] 2.2 `job-type-text-resolver.mjs` 改为记录匹配位置：长匹配优先、复合词头规则、
      技术语言豁免；`hr` / `人事` / `人才引进` 映射到「人力资源」

## 3. 验证

- [x] 3.1 解析器单测：bad case 不出现任何运营类型；HR 族包含招聘/HRBP/人力资源；
      「Python数据分析」同时保留 Python 与数据方向；既有用例不回归
- [x] 3.2 生成器单测：系统提示包含职业方向规则与反例；新示例零错误通过
- [x] 3.3 `pnpm test:unit` 2064 passed / 11 skipped；`pnpm verify` 与
      `verify:typecheck-ratchet`（114 = 基线）通过；`build:unpack` 后目标 E2E 44 passed
- [x] 3.4 `openspec validate infer-job-family-from-keywords --strict` 通过
