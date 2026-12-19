## Why

「通过筛选条件生成搜索条件」目前会生成固定组合条件，但规则不完整：第一条不保证是空条件（可能额外限制职位），其余条目与筛选条件的对应关系及城市覆盖依赖模型自觉，可能漏掉用户期望的城市或输出多余城市。需要把生成规则收敛为：第一条全空、其余按筛选条件生成、每个用户期望城市至少一条，遍历方式固定为「使用固定组合条件进行遍历」，并在主配置页与配置向导两条入口都生效。

## What Changes

- 生成提示词与规范化统一要求固定组合条件：
  - 无条件的空条件行固定放在第一条（`city/salary/experience/degree/industry/scale` 均为空）；
  - 后续条目根据用户设置的筛选条件（薪资、工作经验、学历、行业、规模等）生成；
  - 用户设置了期望城市时，每个城市至少对应一条条件；模型漏掉的城市由规范化补齐，未配置的城市丢弃并记录错误；
  - 除第一条外的重复空条件去重；
  - `combineRecommendJobFilterType` 固定为 `2`（使用固定组合条件进行遍历）。
- 规范化接收筛选条件上下文（期望城市列表），使主配置页与配置向导（共用同一 IPC）都得到一致结果。
- 更新生成器/主配置页/向导的单元与 E2E 断言（第一条空条件、当前组合条件数、保存内容）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `search-authoring`: 调整「主配置页通过筛选条件生成搜索条件」对固定组合条件结果的规范化约束（首条空条件、按筛选条件生成、每个期望城市至少一条）。
- `onboarding`: 明确向导内「通过筛选条件生成搜索条件」生成固定组合条件时同样遵循首条空条件、按筛选条件生成、每个城市至少一条的规则。

## Impact

- `packages/geek-auto-start-chat-with-boss/search-condition-generator.mjs` 及其单测
- `packages/ui/src/main/features/filter-authoring/ipc.ts`（把筛选条件上下文传给规范化）
- `e2e/auto-chat-config.spec.ts`、`e2e/oobe-onboarding.spec.ts`
- 不新增 IPC 或配置字段；主配置页与向导的 UI 结构不变。
