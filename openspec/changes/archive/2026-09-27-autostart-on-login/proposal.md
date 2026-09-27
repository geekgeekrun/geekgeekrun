## Why

蓝图⑤第 3 条明确提到：**"开机自启是否随之要做？"**

现状：daemon 依赖 UI（Electron 主进程）来拉起——UI 没开，daemon 就没启动。如果用户配置了 schedules 定时任务，但开机没手动打开 UI，定时任务就不会触发。

开机自启是 schedules-engine 的自然配套：
- UI 设置"开机启动 geekgeekrun"→ 系统登录后 Electron 自动启动 → daemon 随之拉起 → ScheduleService 开始扫描
- 用户无需手动打开 UI，定时任务自动执行

但也有另一条路：daemon 独立启动（不依赖 Electron），开机自启的是 daemon 而非 UI。这需要 daemon 有自己的启动器（`daemon.exe` / `daemon.service`），目前还没有。

**本 change 走"UI 开机自启 → daemon 随之拉起"路径**——和现状的 UI→daemon 启动关系一致，零额外基础设施。daemon 独立化留作后续 change。

## What Changes

UI 侧新增开机自启设置项：
- 渲染层 设置页 加一个"开机自动启动 geekgeekrun"开关
- 主进程用 Electron `app.setLoginItemSettings({ openAtLogin: true })` 实现
- 开关状态持久化到 config（走 daemon-config-api 或直接写 JSON）
- 首次启动引导（可选）：首次打开时询问"是否开机自启"

daemon 侧：无改动——它本来就是被 UI 拉起的，UI 自启了它自然就起来。

## Capabilities

### New Capabilities
- `app.setLoginItemSettings` 调用
- 渲染层开机自启开关 UI

### Modified Capabilities
- 无

## Impact

```
新增：
  packages/ui/src/main/utils/autostart.ts           (封装 setLoginItemSettings + get/set)

修改：
  packages/ui/src/renderer/src/page/Settings/index.vue  (加开关)
  packages/ui/src/preload/index.ts                      (暴露 window.api.autostart)

依赖：
  无新依赖（Electron 自带 setLoginItemSettings）
  和 daemon-config-api 配合存储开关状态
```
