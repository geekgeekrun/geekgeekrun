## 1. 配置页：下拉改分段单选

- [ ] 1.1 类型 1 的月薪 / 总包由 `el-select` 换成横排 `el-radio-group` +
      `el-radio-button`，选项取自 `expectSalaryCalculateWayOption` 的短标签（新增
      `shortName`），保留 `change` 后的 12 个月换算
- [ ] 1.2 未勾选计薪方式时单选组随区间一起禁用

## 2. 向导：薪资步骤与配置页同构

- [ ] 2.1 标题改为「薪资」，说明文案与配置页一致，补「要投递的计薪方式（至少选择一项）」
- [ ] 2.2 勾选列改为 `flex flex-col gap-6px w400px`；类型 1 使用与配置页相同的横排
      `el-radio-group` + `el-radio-button`（短标签同源）
- [ ] 2.3 区间行改为 `ml-24px flex flex-wrap items-center gap-8px w-full` + `flex-1`
      输入框；未勾选时降透明度；步进与配置页一致（类型 1 为 0.25，其余 1）
- [ ] 2.4 单位只在该侧有值时显示，类型 1 为「千元 / 万元」，其余为各自单位
- [ ] 2.5 保留量级上限、两位小数收敛、下限大于上限拦截与关键词上限
- [ ] 2.6 薪资摘要改为「只投递计薪方式为「…」的职位；薪资范围：…」，由新增的
      `formatSalaryTypesSentence` 统一产出，向导预览与最终 Prompt 共用；同时去掉
      「89万 以上」里数字与单位间的空格

## 3. 验证

- [ ] 3.1 更新 `PromptWizardDialog.test.ts`：选项文案、行高重置、单位出现时机、摘要措辞
- [ ] 3.2 更新 `auto-chat-config.spec.ts`：配置页单选组、切换换算、向导标签与区间选择器
- [ ] 3.3 `pnpm test:unit` 全绿
- [ ] 3.4 `build:unpack` 后跑目标 E2E
- [ ] 3.5 `openspec validate unify-salary-section-controls --strict` 通过
- [ ] 3.6 `pnpm verify` 与 `verify:typecheck-ratchet` 不回归
