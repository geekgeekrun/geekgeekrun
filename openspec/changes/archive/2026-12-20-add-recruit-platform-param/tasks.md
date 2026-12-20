## 1. 平台常量与上报参数

- [x] 1.1 新增 `packages/utils/analytics/recruit-platform.mjs` / `recruit-platform.d.mts`，定义 `boss` / `liepin` / `linkedin`
- [x] 1.2 `GtagPlugin` 的 `new_chat_startup` 与 `job_marked_as_not_suit` 上报 `recruitPlatform: 'boss'`
- [x] 1.3 `LAUNCH_BOSS_SITE` 手动路径的两处 `gtag` 调用上报 `recruitPlatform: 'boss'`

## 2. 测试

- [x] 2.1 新增 `GtagPlugin.test.ts` 断言两事件 payload 包含 `recruitPlatform: 'boss'`
- [x] 2.2 E2E 断言 `new_chat_startup` / `job_marked_as_not_suit` 携带 `recruitPlatform: 'boss'`
- [x] 2.3 单测与相关 E2E 通过，`build:unpack` 成功

## 3. OpenSpec 文档

- [x] 3.1 更新 `openspec/specs/analytics/spec.md` 增加「求职平台标识参数」要求
- [x] 3.2 同步更新已归档 `add-feature-analytics`、`add-analytics-trajectory` 文档
- [x] 3.3 归档本变更（`2026-12-20-add-recruit-platform-param`）
