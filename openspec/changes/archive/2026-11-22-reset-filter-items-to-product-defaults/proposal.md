## Why

配置页状态圆点的双击语义，此前是「恢复页面加载时的值」（`improve-filter-config-feedback` 的
D4），随后 `reset-expect-companies-to-empty` 又单独为「期望投递公司」开了「恢复为空值」的
例外，并在 D1 中明确否决过「把所有筛选项都改成产品默认值」。

实际使用中，用户已有自定义配置时双击圆点，值会回到原样（页面加载值 = 当前配置），看起来
像「没有生效」；用户明确期望的是「双击恢复默认值」，并指出默认值应以首次运行的模板
`default-config-file/boss.json` 为准。这属于产品意图的变更，而不是实现偏离既有 spec，因此
用本变更记录反转上一条归档变更 D1 的理由，避免归档记录之间留下互相矛盾的说法。

代码与主 spec 已随 `0a9d2b74` 落地；本变更用于补记提案、决策与任务清单。

## What Changes

- 双击七个筛选项的圆点，统一恢复为 `default-config-file/boss.json` 的模板值：工作地与工作
  经验清空、薪资回到「月薪（K）」且区间清空、职位三项正则清空并回到「且」模式、活跃度回到
  模板值、期望投递公司与屏蔽公司正则清空。其中「期望投递公司」的产品默认值本就是空值。
- 重置只改表单内存值，MUST NOT 写盘或触发数据迁移。
- 圆点提示从「双击恢复初始值」改为「双击恢复默认值」；「期望投递公司」仍为「双击清空」。
- 默认值映射抽到 `filter-defaults.ts`，并新增单测钉住七项默认值与模板一致；薪资分组
  `salaryTypeGroups` 同步移入 `common.ts` 共用，避免页面与默认值模块各抄一份。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 配置页筛选条件状态圆点的单条恢复语义——由「恢复页面加载时的值」改为
  「恢复 `default-config-file/boss.json` 的产品默认值」。

## Impact

- `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue`：
  删除页面加载快照，`resetFilterItem` 按默认值回填；引用抽出的默认值映射与薪资分组。
- 新增 `.../GeekAutoStartChatWithBoss/filter-defaults.ts` 与 `filter-defaults.test.ts`；
  `.../common.ts` 收纳 `salaryTypeGroups`。
- `.../components/FilterStatusDot.vue` 与单测：默认提示改为「双击恢复默认值」。
- `e2e/auto-chat-config.spec.ts`：新增「加载值不同于默认值」的重置用例，改写工作地重置用例。
- 主 spec `openspec/specs/filter-authoring/spec.md` 已同步。
- 配置写盘、迁移、模板与 daemon 端点均不涉及。
