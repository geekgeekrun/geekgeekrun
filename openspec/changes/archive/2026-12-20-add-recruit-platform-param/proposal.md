## Why

程序当前只接入 BOSS 直聘，但后续可能支持猎聘、领英等其它求职平台。开聊与标记不合适事件目前没有字段标识职位来源平台，后续多平台数据将无法区分；因此需要为这两类事件增加统一的 `recruitPlatform` 枚举参数。

## What Changes

- 为 `new_chat_startup` 与 `job_marked_as_not_suit` 增加 `recruitPlatform` 参数：
  - `boss` 表示来自 BOSS 直聘的工作；
  - `liepin` 表示来自猎聘的工作；
  - `linkedin` 表示来自领英的工作。
- 当前 BOSS 直聘的自动开聊 worker（`GtagPlugin`）与手动逛页面（`LAUNCH_BOSS_SITE`）路径统一上报 `'boss'`。
- 新增共享常量模块 `packages/utils/analytics/recruit-platform.mjs`（含 `.d.mts`），后续平台接入统一复用，禁止自造字符串。
- 更新 analytics 主 spec 及已归档的 `add-feature-analytics` / `add-analytics-trajectory` 文档，明确 `recruitPlatform` 为既有事件的非敏感追加字段。
- 补充 `GtagPlugin` 单测与 mock 自动开聊 E2E 断言。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `analytics`: 新增「求职平台标识参数」要求，并允许按独立规范为既有事件追加非敏感枚举字段。

## Impact

- `packages/utils/analytics/recruit-platform.mjs` / `recruit-platform.d.mts`
- `packages/ui/src/main/utils/gtag/GtagPlugin.ts` 及其单测
- `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts`
- `e2e/mock-auto-chat.spec.ts`、`e2e/mock-auto-chat-negative.spec.ts`
- `openspec/specs/analytics/spec.md` 及相关归档文档
