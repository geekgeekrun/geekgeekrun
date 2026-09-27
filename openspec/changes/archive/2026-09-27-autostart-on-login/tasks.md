> **实施说明（2026-09-27）**：本变更此前 1/9，无任何代码。本次实现。
>
> 一处与原计划的偏离：**不自己持久化开关状态**。`app.getLoginItemSettings()` 直接
> 反映系统实际状态，再存一份 JSON 只会产生「配置说开着、系统其实没开」的不一致。
>
> 另外刻意做的一点：开发态与系统拒绝时**显式报告不可用并给出原因**，
> 而不是「设置成功了但行为莫名其妙」——与 P6 运行时那条「如实告知」同一个道理。

## Preconditions

- [x] Electron 主进程已能正常启动 daemon
- [x] 开关状态的存储
      —— **不需要自己存**：`app.getLoginItemSettings()` 直接反映系统实际状态，
      再存一份 JSON 只会产生"配置说开着、系统其实没开"的不一致。以系统为准。

## Tasks

- [x] 1. `packages/ui/src/main/utils/autostart.ts` — 封装 `app.getLoginItemSettings()` / `app.setLoginItemSettings({ openAtLogin })`
      —— `packages/ui/src/main/utils/autostart.ts`，读写都返回 `{enabled, available, unavailableReason}`
- [x] 2. preload 暴露 `window.api.autostart.get()` / `set(enabled)`
      —— `window.api.autostart.get()/set()`，`preload/index.d.ts` 同步补类型
- [x] 3. 渲染层设置页（Settings/index.vue）加 checkbox
      —— 加在左侧导航「全局设置」组（该应用没有独立 Settings 页），带 el-switch
- [x] 4. 开关状态持久化：先写 JSON（`settings.json`），daemon-config-api 落地后改 HTTP
      —— 见上方前置项：以系统状态为准，不另存 JSON
- [x] 5. 开发环境检测 `app.isPackaged`，未打包时开关显示 disabled + tooltip
      —— `app.isPackaged` 为 false 时 `available:false` + 原因，开关禁用并用 tooltip 说明为什么
- [x] 6. UI tsc 通过 + 全量测试通过
      —— UI 构建通过；typecheck 棘轮未升；全量 1090 例全绿
- [x] 7. OpenSpec validate + git commit
      —— validate 通过

## Acceptance

- 打包后勾选开关 → 系统登录自动启动
- 重启后开关状态保持
- 开发环境下开关显示但不注册（避免 dev 时污染注册表）
