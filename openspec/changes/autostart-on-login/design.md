## 实现路径

### Electron API

```typescript
// packages/ui/src/main/utils/autostart.ts
import { app } from 'electron'

export function isAutostartEnabled(): boolean {
  const settings = app.getLoginItemSettings()
  return settings.openAtLogin
}

export function setAutostart(enabled: boolean): void {
  app.setLoginItemSettings({ openAtLogin: enabled })
}
```

**注意**：`setLoginItemSettings` 在 Windows 上需要应用已打包（`app.isPackaged === true`）。
开发环境下调用是 no-op——所以开发时开关可以开但不生效，打包后才真正注册注册表项。

### 持久化

开关状态存到 config（`runtime/config/settings.json` 里 `autostart.enabled: true`）。
daemon-config-api 落地后走 HTTP；未落地前直接写 JSON 文件。

### 渲染层开关

设置页加一个 checkbox，绑定到 preload 暴露的 `window.api.autostart.get()` / `set()`。

## 平台差异

| 平台 | 实现 | 备注 |
|---|---|---|
| Windows | 注册表 Run 键 | Electron 自动处理；打包后生效 |
| macOS | LaunchAgent plist | Electron 自动处理 |
| Linux | `.config/autostart/*.desktop` | Electron setLoginItemSettings 不支持 Linux——需降级方案（在 autostart.ts 里加 Linux fallback） |

Linux fallback 可以后续再做——主流开发平台是 Windows + macOS。

## 和 schedules-engine 的配合

autostart 开了 → UI 登录时自动启动 → daemon 拉起 → ScheduleService 扫描 schedules.json → 到期任务触发。
三者零耦合——autostart 只管"让 UI 起来"，daemon 起来后 schedules 自己管触发。

## 验证

- Electron `setLoginItemSettings` 在打包后生效（开发环境自动跳过）
- 开关状态持久化，重启后保持
- 渲染层 UI 开关与系统设置一致
