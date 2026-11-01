## 1. 共享策略配置

- [ ] 1.1 新增 `not-suit-strategy-options.mjs`：选项/短名、默认值、字段键、合法性校验、从表单提取；补单测
- [ ] 1.2 `NotSuitStrategyCard.vue` 改用共享选项，界面与文案不变

## 2. 向导

- [ ] 2.1 新增「不合适处理」步骤：有条件时展示、无条件跳过；初值取表单；按条件展示对应策略与标注范围
- [ ] 2.2 `WizardConditions` 携带 `notSuit`；完成时不写配置
- [ ] 2.3 Prompt 草稿按工作地/薪资/经验/公司正则/职位/活跃度写入处理方式

## 3. 预览与应用

- [ ] 3.1 规则预览新增「不合适时怎么处理」「不合适标注范围」两列，按字段类别映射
- [ ] 3.2 应用规则时合并策略配置；手动生成使用当前表单值
- [ ] 3.3 AI Prompt 应用时把向导选择的策略回填表单
- [ ] 3.4 `FILTER_RULE_FIELD_KEYS` 与历史/收藏快照包含策略字段

## 4. 测试

- [ ] 4.1 核心单测：Prompt 分类处理行、共享选项校验、向导条件
- [ ] 4.2 组件单测：向导新步骤/跳过/初值/完成、预览两列/映射、应用回填、历史
- [ ] 4.3 E2E：向导六步与空条件跳过、Prompt 预览处理行、规则预览两列与应用回填

## 5. 验收

- [ ] 5.1 `pnpm test:unit`、`pnpm test:coverage`、`pnpm verify`、`verify:typecheck-ratchet` 通过
- [ ] 5.2 `build:unpack` 后 `auto-chat-config.spec.ts` 通过
- [ ] 5.3 `openspec validate wizard-not-suit-strategy --strict` 通过；同步修订 `add-prompt-and-filter-tooling` 后其严格校验仍通过
