## Why

新的 NSIS 卸载器在删除程序文件之前需要先让所有 geekgeekrun 进程退出；产品仍在运行时删除会失败一半。现有产品没有面向安装器的无界面、可等待的「预卸载」入口：`--installer-request-quit` 只是让单个实例退出，安装器无法确认所有进程（UI、守护进程、Electron 子进程）都已结束。

## What Changes

- 新增无值的 `--uninstall` 命令行开关：主进程在任何窗口、单实例锁、守护进程和 `--mode` 分发之前处理它；进程不创建界面。
- Windows 下先执行 `taskkill /IM geekgeekrun.exe /FI "PID ne <当前PID>"`（不带 `/F`，向 GUI 进程发 WM_CLOSE 请求优雅退出，排除自身），等待 5 秒，再执行 `taskkill /F /IM geekgeekrun.exe` 强制结束所有同名进程（包括自身）。
- 非 Windows 平台不执行 `taskkill`，记录后直接退出；NSIS 安装器只在 Windows 上运行。
- `nsis-product.json` 增加 `preUninstallArgs: "--uninstall"` 与 `preUninstallTimeoutMs`，并把 `uninstallDoneUrl` 指向卸载调查讨论页；打包脚本把 `build-info.json` 的 `buildVersion` / `buildHash` 合并进产品配置，供安装器 footer 使用。
- 补单元测试：命令顺序、5 秒等待、平台分支、优雅阶段失败仍强制结束、普通启动不误触发。
- 不改变普通启动、`--mode` 分发、单实例、守护进程、窗口体系，也不在 `--uninstall` 进程里删除任何文件或注册表。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `desktop-app`: 新增 Windows 安装器预卸载命令（`--uninstall`）要求。

## Impact

- `packages/ui/src/main/index.ts`：在 `--mode` 分发前识别 `--uninstall`。
- `packages/ui/src/main/features/uninstall-pre-process.ts`（新增）：Windows 停止序列与可测试的依赖注入。
- `packages/ui/src/main/features/uninstall-pre-process.test.ts`（新增）。
- `packages/ui/scripts/nsis-product.json`：预卸载参数与反馈网址。
- `packages/ui/scripts/build-nsis-installer.ps1`：把 build-info 合并进产品配置。
- 不涉及数据库、daemon 端点、渲染层或窗口代码。
