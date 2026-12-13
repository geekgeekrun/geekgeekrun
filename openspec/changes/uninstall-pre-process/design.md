## Context

NSIS 卸载器（`nsis-modern-ui-demo` 的 specs/008）在删除任何文件之前会启动
`"$INSTDIR\geekgeekrun.exe" --uninstall`，限时等待它退出；它期望该命令自己完成「优雅停止 → 等待 5 秒 →
`taskkill /F /IM`」。安装器随后再跑一次兜底 taskkill。

产品侧的启动入口是 `packages/ui/src/main/index.ts`：当前只解析 `--mode`，无 mode 时进入桌面 UI。
`--uninstall` 必须在任何窗口、单实例锁、守护进程与 `--mode` 分发之前处理，否则会创建 UI 或抢单实例锁，
且无法在已有实例运行时执行。

## Goals / Non-Goals

**Goals**

- 一个无界面的 `--uninstall` 进程：先优雅请求所有同名进程退出，5 秒后强制结束全部同名进程并退出。
- 行为可单测：平台、命令执行、等待与退出都可注入。
- 安装器打包配置能真正把该命令（以及 build-info footer）传给产品安装包。

**Non-Goals**

- 不实现文件/注册表/数据删除（仍由 NSIS 卸载器负责）。
- 不实现 macOS/Linux 的卸载命令（安装器是 Windows-only）。
- 不改变 `--mode`、单实例、守护进程生命周期或任何窗口行为。

## Decisions

### D1：在 `main/index.ts` 的 async 入口最前面处理

在 `minimist` 解析之后、`switch (runMode)` 之前判断 `--uninstall`，动态 import
`features/uninstall-pre-process` 并 `await` 它，然后 `return`。这样不会进入 `default` 分支、
不会 `requestSingleInstanceLock()`、不会创建窗口或拉起守护进程。

### D2：Windows 用两级 `taskkill`，不经过 shell

- 优雅阶段：`spawnSync('taskkill', ['/IM', 'geekgeekrun.exe', '/FI', 'PID ne <当前PID>'], { stdio: 'ignore', windowsHide: true })`。
  不带 `/F` 时 taskkill 向 GUI 进程发送 WM_CLOSE，主 UI 走正常退出与守护连接清理；`/FI` 排除
  `--uninstall` 自身，保证它能活过 5 秒再执行强制阶段。
- 5 秒后强制阶段：`spawnSync('taskkill', ['/F', '/IM', 'geekgeekrun.exe'], ...)`。它会同时结束
  `--uninstall` 自身（它也是 `geekgeekrun.exe`，且没有窗口），符合「再杀一次自己」。
- 映像名固定为 `geekgeekrun.exe`（`nsis-product.json` 的 `exe`），不从 `process.execPath` 推导：
  开发模式下 `process.execPath` 是 `electron.exe`，按它 taskkill 会误杀其它 Electron 进程。
- 使用 `spawnSync` 而非 shell；不解析 taskkill 的本地化输出，失败也不阻止后续强制阶段。

### D3：非 Windows 直接退出

NSIS 安装器只在 Windows 运行。`platform !== 'win32'` 时记录一行日志并返回，不执行任何进程操作。

### D4：依赖注入便于测试

`runUninstallPreProcess(deps)` 接受 `platform`、`imageName`、`runTaskkill`、`delay`、`exit`、`log`。
测试断言：命令顺序、`/IM` 与 `/F` 参数、5000ms 等待、优雅失败仍强制、非 Windows 不调用、默认退出码 0。
生产调用使用默认依赖（`process.platform`、`spawnSync`、`setTimeout`、`process.exit`）。

### D5：打包配置同时接上安装器的预卸载与 footer

- `nsis-product.json` 增加 `preUninstallArgs: "--uninstall"`、`preUninstallTimeoutMs: 60000`；
  `uninstallDoneUrl` 改为 `https://github.com/geekgeekrun/geekgeekrun/discussions/new?category=uninstall-survey`。
- `build-nsis-installer.ps1` 读取 `packages/ui/src/common/build-info.json`，把 `buildVersion` / `buildHash`
  合并进临时的产品配置再传给 NSIS 构建；安装器的 footer 需要这两个字段。
- 这些键在尚未支持它们的老安装器分支上会被忽略，不会破坏现有打包。

## Risks

| 风险 | 缓解 |
|------|------|
| `taskkill /IM` 对无窗口的 daemon / `--uninstall` 进程报错 | 忽略输出，5 秒后 `/F` 统一兜底 |
| 强制阶段把自己杀掉，`exit(0)` 不执行 | 这正是期望路径；任务管理器/安装器看到进程消失即可 |
| 开发模式下误杀其它 Electron 进程 | 固定映像名 `geekgeekrun.exe`，不用 `process.execPath` |
| 非 Windows 上误执行 taskkill | 平台分支先返回 |
| 老安装器不支持预卸载配置 | 新键被忽略；安装器升级后自动生效 |

## Migration Plan

1. 落地本变更后，普通 `geekgeekrun.exe` 启动行为不变。
2. 安装器侧的 specs/008 合入 `geekgeekrun` 分支后，打包脚本通过 `preUninstallArgs` 调用新开关。
3. 回滚：删除 `--uninstall` 分支与产品配置中的两个键即可；不会留下数据迁移。
