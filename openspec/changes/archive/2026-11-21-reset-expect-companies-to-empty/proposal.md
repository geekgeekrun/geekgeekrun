## Why

配置页「期望投递公司」的初始值可能是一份历史公司名单：旧 `target-company-list.json` 里的
256 家公司在配置版本迁移时被写进 `boss.json.expectCompanies`。状态圆点的「双击恢复初始值」
会把这 256 家原样恢复回来，用户看到的是「重置后仍然在筛公司」，而不是期望的「重置为不限
公司」。这份名单是自动迁移的产物，不是用户当次显式选择的筛选条件，恢复它等于替用户重新
开启一个公司白名单。

## What Changes

- 配置页「期望投递公司」的状态圆点双击（或回车）后**清空为空值**（不限公司），不再恢复
  页面加载时的公司名单；其余筛选项仍恢复页面加载时的值。
- 该圆点的悬停提示改为说明「双击清空」，成功提示改为「已清空“期望投递公司”」，不再使用
  「已恢复初始值」的说法。
- **不改动任何已有配置**：不写数据迁移、不清空用户 `boss.json` 里已保存的 `expectCompanies`。
- 新用户默认值保持现状：模板 `default-config-file/boss.json` 的 `expectCompanies` 仍是
  `[]`，本次不需要改动。
- 旧 `target-company-list.json` 的回填逻辑保持不变（只影响尚未迁移的旧配置），本次只改
  「双击重置」这一动作的语义。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 配置页筛选条件状态圆点的单条恢复语义——「期望投递公司」重置为空值
  而不是页面加载值。

## Impact

- `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue`：
  `resetFilterItem` 对 `expectCompanies` 使用空值，并调整成功提示。
- `.../components/FilterStatusDot.vue`：新增可选的恢复动作说明，供该筛选项显示「双击清空」。
- 单测：`FilterStatusDot.test.ts` 覆盖提示文案；E2E `e2e/auto-chat-config.spec.ts`
  用带公司名单的配置验证双击后输入框为空、圆点变灰，且其它筛选项仍恢复加载值。
- 配置、迁移、模板与 daemon 端点均不涉及。
