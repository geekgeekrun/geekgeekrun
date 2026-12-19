## Context

「通过筛选条件生成搜索条件」由 `packages/geek-auto-start-chat-with-boss/search-condition-generator.mjs` 生成并规范化，主配置页与配置向导共用主进程 `filter-authoring:generate-search-conditions`。当前提示词已要求固定组合条件按城市分条，但没有强制首条空条件，也没有在规范化阶段校验城市覆盖；因此模型漏城市或把空条件放在其它位置时，结果不可控。规范化目前只拿到模型输出，拿不到筛选条件里的期望城市列表。

## Goals / Non-Goals

**Goals:**

- 固定组合条件结果第一条恒为全空条件；其它条目按筛选条件生成；用户设置的每个期望城市至少一条；遍历方式固定为固定组合（2）。
- 主配置页与配置向导共用同一套规范化规则并同时生效。
- 测试覆盖生成器、主配置页与配置向导的表现。

**Non-Goals:**

- 不改 OOBE 按城市自动生成条件的既有行为（非 AI）：它仍按城市生成每城一条、无首条空条件。
- 不改筛选历史/收藏结构与后端 kind。
- 不新增设置项或 UI 控件。

## Decisions

### D1 规范化阶段强制规则，而非只靠提示词

修改 `search-condition-generator.mjs`：

- `buildSearchConditionGenerationMessages` 提示词明确：第一条输出 `{}` 空条件；后续条目根据筛选条件组合；每个期望城市至少一行；无任何筛选条件时只输出空条件。
- `normalizeSearchConditionsResult(payload, options)` 接受 `filterForm` 上下文，抽取其中 `expectCityList` 并解析为 BOSS 城市名集合：
  - 所有合法条件行先归一为六字段对象；去除全部为空的行（后续统一补第一条空行），按六字段 canonical key 去重；
  - 有期望城市列表时，丢弃不在列表中的城市字段并记错误；统计结果中出现的城市，对每个缺失的期望城市补一条仅含 `city` 的空字段行；
  - 最终返回 `[空条件行, ...非空条件行]`；若没有非空行则只返回一条空条件。
  - `combineRecommendJobFilterType` 仍固定返回 `STATIC_COMBINE (2)`。
- 主进程 IPC 在 `parseAndNormalizeSearchConditions(content, { filterForm: payload.form })` 传入筛选条件上下文；主配置页与向导共用这一路径，因此两边规则一致。

### D2 更新测试与 E2E 断言

- 生成器单测：首条空条件、漏城市补齐、非期望城市丢弃、重复空条件去重、无筛选条件只有一条空条件。
- 主配置页 E2E stub 返回规范化后的结果（首条空 + 杭州行），断言固定组合条件行数/当前组合条件数变化与保存后的 `staticCombineRecommendJobFilterConditions`；向导 E2E 同样断言首条空条件与城市行，并保持遍历方式为固定组合。

## Risks / Trade-offs

- [首条空条件会多一次无筛选的遍历组合] → 符合产品约定「第一条一般全空」，运行时按空条件遍历一次，用户可手动删除。
- [模型漏城市时补的城市行只有城市字段] → 保证覆盖城市且不臆造其它限制；用户可在界面继续补薪资/经验。
- [旧测试/E2E 断言的条件行数变化] → 同步更新断言与 stub 数据。

## Migration Plan

无数据迁移；仅影响之后通过 AI 生成的新结果。
