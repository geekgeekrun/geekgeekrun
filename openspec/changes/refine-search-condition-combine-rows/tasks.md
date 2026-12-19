## 1. 生成器与规范化

- [x] 1.1 更新生成提示词：首条空条件、后续按筛选条件组合、每个期望城市至少一条、遍历方式固定 2。
      —— `SEARCH_CONDITION_GENERATION_SYSTEM_PROMPT` 示例与规则同步更新。
- [x] 1.2 更新规范化：接收 `filterForm` 上下文，强制首条空条件、去重后续空条件、丢弃非期望城市、补齐缺失期望城市。
      —— `normalizeStaticConditions` 返回 `[空条件, ...非空条件]`；`pickExpectedCities` 解析 `expectCityList`（兼容「市」后缀）。
- [x] 1.3 主进程 IPC 传入筛选条件上下文到规范化。
      —— `parseAndNormalizeSearchConditions(content, { filterForm })`，主配置页与向导共用。

## 2. 测试与验收

- [x] 2.1 更新 `search-condition-generator.test.mjs`：首条空条件、城市补齐/丢弃、空条件去重、无筛选条件场景。
      —— 8 条单测通过。
- [x] 2.2 更新主配置页与向导 E2E stub/断言（首条空条件、条件数、保存内容、向导固定组合遍历）。
      —— 主配置页与 OOBE 各更新搜索条件生成用例（首条空条件行、当前组合条件数 2、保存内容）。
- [x] 2.3 运行生成器单测、相关 web 单测与 `openspec validate refine-search-condition-combine-rows --strict`。
      —— 生成器 8 例、web 相关 30 例通过；OpenSpec valid。
- [x] 2.4 在 devbox 上验证主配置页与向导生成结果（匹配新规则）。
      —— 目标 E2E 两条（主配置页生成回填与 OOBE 生成+旧历史）均通过。
