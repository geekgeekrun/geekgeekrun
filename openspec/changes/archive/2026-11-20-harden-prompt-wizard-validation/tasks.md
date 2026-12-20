## 1. 共享常量与 Prompt 构建器

- [x] 1.1 把 `filter-rule-generator.mjs` 的 `SALARY_SUSPICIOUS_ABOVE` 移到
      `salary-filter.mjs`，导出为 `SALARY_MAGNITUDE_LIMITS`；生成器改为引用，行为不变
- [x] 1.2 `filter-prompt-builder.mjs` 的公司描述渲染折叠换行（`\n+` → `；`，连续分号去重），
      并补单测：多行描述只占一行、单行描述不变

## 2. 向导薪资约束

- [x] 2.1 薪资输入增加按计薪方式取值的 `:max`（类型 1 随月薪/总包切换，类型 2-5 各用自己的
      量级）。**偏离 D1**：未使用 `:precision="2"`——它会把整数值格式化成 `30.00`，与配置页
      观感不一致；改为 `@change` 时四舍五入到两位小数，整数仍显示为 `30`
- [x] 2.2 下限大于上限时拦住「下一步 / 完成」并提示（D3），覆盖每种计薪方式
- [x] 2.3 `hasSalaryCondition` 改为「勾选了任意计薪方式」（D4），补组件测试断言
      「只勾类型不填范围」也展示薪资行、且预览与步骤判定一致

## 3. 向导关键词与自由文本

- [x] 3.1 关键词加 `KEYWORD_MAX_COUNT = 10` / `KEYWORD_MAX_LENGTH = 20`；超限时在步骤内
      给出说明，并在「下一步 / 完成」时拦住
- [x] 3.2 补组件测试：超量、超长、刚好在上限（10 个 × 20 字）、去重后计数

## 4. 验证

- [x] 4.1 `pnpm test:unit` 2056 passed / 11 skipped
- [x] 4.2 `auto-chat-config.spec.ts` 补一条真实界面用例：薪资超上限被钳制、下限大于上限
      拦住下一步、关键词超量提示
- [x] 4.3 `build:unpack` 后跑目标 E2E：44 passed
- [x] 4.4 `openspec validate harden-prompt-wizard-validation --strict` 通过
- [x] 4.5 `pnpm verify` 通过；`verify:typecheck-ratchet` 114 = 基线
