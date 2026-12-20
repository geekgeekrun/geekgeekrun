## Context

`new_chat_startup` 与 `job_marked_as_not_suit` 目前由两条路径上报：自动开聊 worker 的 `GtagPlugin`（监听 `newChatStartup` / `jobMarkedAsNotSuit` hooks），以及手动逛页面 `LAUNCH_BOSS_SITE` 中的直接 `gtag` 调用。两处都会附带 `encryptJobId`、`jobSource` 等字段，但没有平台维度。

## Goals / Non-Goals

**Goals:**

- 为两个事件统一增加 `recruitPlatform` 枚举参数，当前 BOSS 路径均为 `'boss'`。
- 提供集中常量 `RECRUIT_PLATFORMS`（`boss` / `liepin` / `linkedin`），供后续平台复用。
- 保持事件名、既有参数与触发语义不变。

**Non-Goals:**

- 不改变数据库记录结构、任务调度、页面注入或手动/自动开聊流程。
- 不修改 `markFrom`、`markOp`、`markReason` 等既有字段语义。
- 不为其它事件批量追加平台字段。

## Decisions

### D1 使用共享常量管理平台枚举

在 `packages/utils/analytics/recruit-platform.mjs` 导出冻结对象 `RECRUIT_PLATFORMS = { BOSS: 'boss', LIEPIN: 'liepin', LINKEDIN: 'linkedin' }`，并提供类型声明。`GtagPlugin` 与 `LAUNCH_BOSS_SITE` 从常量取值，避免字符串拼写漂移；后续接入其它平台时新增或复用对应键。

### D2 作为既有事件的追加字段

`recruitPlatform` 同时加入 `new_chat_startup` 与 `job_marked_as_not_suit` 的 payload，不修改事件名与其它参数；既有事件注册表无需变更（legacy 事件保留参数）。spec 中将其定义为有限枚举字段，明确允许此类非敏感追加字段并更新归档文档。

### D3 覆盖自动开聊与手动逛两条路径

- `GtagPlugin` 的 `newChatStartup` / `jobMarkedAsNotSuit` tap：追加 `recruitPlatform: RECRUIT_PLATFORMS.BOSS`。
- `LAUNCH_BOSS_SITE` 直接 `gtag('job_marked_as_not_suit' | 'new_chat_startup', ...)`：同样追加 `recruitPlatform: RECRUIT_PLATFORMS.BOSS`。
- 增加 `GtagPlugin.test.ts` 断言两个事件的 payload；E2E 在 mock-auto-chat 的 `new_chat_startup` 断言与 mock-auto-chat-negative 的本地标记 `job_marked_as_not_suit` 断言中校验 `recruitPlatform === 'boss'`。

## Risks / Trade-offs

- [历史事件没有平台字段] → 仅新产生的数据带 `recruitPlatform`，旧数据分析时按 BOSS 平台默认处理。
- [后续平台忘记使用枚举] → 共享常量 + spec/测试约束，后续新增事件上报须引用 `RECRUIT_PLATFORMS`。

## Migration Plan

无数据迁移；回滚时删除 `recruitPlatform` 上报与常量模块即可。
