## Preconditions

- [x] Electron 主进程已能正常启动 daemon
- [ ] daemon-config-api 落地前先直接写 JSON 文件存储开关状态

## Tasks

- [ ] 1. `packages/ui/src/main/utils/autostart.ts` — 封装 `app.getLoginItemSettings()` / `app.setLoginItemSettings({ openAtLogin })`
- [ ] 2. preload 暴露 `window.api.autostart.get()` / `set(enabled)`
- [ ] 3. 渲染层设置页（Settings/index.vue）加 checkbox
- [ ] 4. 开关状态持久化：先写 JSON（`settings.json`），daemon-config-api 落地后改 HTTP
- [ ] 5. 开发环境检测 `app.isPackaged`，未打包时开关显示 disabled + tooltip
- [ ] 6. UI tsc 通过 + 全量测试通过
- [ ] 7. OpenSpec validate + git commit

## Acceptance

- 打包后勾选开关 → 系统登录自动启动
- 重启后开关状态保持
- 开发环境下开关显示但不注册（避免 dev 时污染注册表）
