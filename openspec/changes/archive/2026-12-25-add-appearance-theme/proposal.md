## Why

牛人快跑已合入暗色模式（明亮 / 暗色 / 跟随系统），但主题状态存储、主题应用方式、应用级设计 token、多窗口同步与设置入口散落在代码里，没有形成可约束后续开发的能力规范。缺少规范已经导致过一次浅色模式配色回归（通用 Element Plus token 直接替换了原设计色值），后续新增页面也缺少统一的适配依据。

## What Changes

- 将「明亮 / 暗色 / 跟随系统」三种外观模式、默认跟随系统、手动选择持久化与多窗口同步固化为 `appearance-theme` 能力。
- 规范主题应用方式：渲染层通过 `html.dark` 与 `color-scheme` 切换 Element Plus 深色变量，并在应用挂载前完成初始化。
- 建立应用级语义设计 token 层：浅色模式 MUST 保持原设计色值，暗色模式 SHALL 映射到 Element Plus 深色 token；组件通过 token 取色，避免再次出现浅色配色回归。
- 固化外观设置入口：全局设置 → 其他设置 → 外观 → 暗色模式，提供明亮 / 暗色 / 跟随系统三选一。
- 明确适配边界：先前版本中已存在的页面纳入本变更；后续新增页面逐步补齐暗色适配。
- 补齐主题能力的自动化验证（hook 单测、设置页 E2E）与浅色/暗色视觉留档；Electron 原生标题栏/窗口外观同步列为后续独立任务。

## Capabilities

### New Capabilities

- `appearance-theme`: 桌面 UI 的外观模式（明亮/暗色/跟随系统）、状态持久化与跨窗口同步、主题应用方式、应用级设计 token 与浅色保真规则、外观设置入口。

### Modified Capabilities

（无）

## Impact

- `packages/ui/src/renderer/src/hooks/useColorScheme.ts`：外观模式状态、持久化、系统主题监听与跨窗口同步。
- `packages/ui/src/renderer/src/main.ts`：引入 Element Plus 深色 CSS 变量并在挂载前初始化主题。
- `packages/ui/src/renderer/src/style/public.scss`：`--app-*` 语义 token 及 `html.dark` 下的暗色映射。
- `packages/ui/src/renderer/src/page/OtherSettings/index.vue`、`router/index.ts`、`MainLayout/LeftNavBar/GlabalConfigPart.vue`：外观设置入口与路由。
- 既有页面与组件中从硬编码色值迁移到 token 的样式改动；后续新增页面需要按同一规则适配。
- 不涉及 daemon、数据库、配置 API 或自动化流程；不改变业务数据与筛选行为。
