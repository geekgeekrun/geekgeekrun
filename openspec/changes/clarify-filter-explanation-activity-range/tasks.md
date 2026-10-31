## 1. 提示词

- [ ] 1.1 `filter-explainer.mjs` 改写活跃度字段说明：选中区间（含末端）不匹配、具体档位例子、滑块之外的更高档位；修复重复的「0=不筛选」。验证：`filter-explainer.test.mjs` 通过
- [ ] 1.2 匹配过程第 7 步与输出要求同步改为「选中区间含末端」表述。验证：单测断言提示词包含对应表述
- [ ] 1.3 单测新增断言：包含「含所选档位」「蓝色高亮区间」、2月内活跃例子、昨日/今日/刚刚活跃；不再出现「低于门槛」与重复文案。验证：`pnpm --filter @geekgeekrun/vitest` 或根 `pnpm test:unit` 通过

## 2. 验收

- [ ] 2.1 全量单测与覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 2.2 配置页 E2E（UI 交互未改，仍验证解读入口与弹窗）
- [ ] 2.3 `openspec validate clarify-filter-explanation-activity-range --strict` 通过
