## 1. 预卸载命令

- [x] 1.1 新增 `packages/ui/src/main/features/uninstall-pre-process.ts`：Windows 两级 taskkill、5 秒等待、
      非 Windows 直接返回、可注入依赖；强制阶段结束后 `exit(0)`。
      —— 优雅阶段为 `taskkill /IM geekgeekrun.exe /FI "PID ne <当前PID>"`（排除自身，保证能活过 5 秒）；
      强制阶段为 `taskkill /F /IM geekgeekrun.exe`；runner 抛错也继续强制阶段。
- [x] 1.2 在 `packages/ui/src/main/index.ts` 的 async 入口最前面处理 `--uninstall`（在 `--mode` 分发、单实例锁、
      窗口与守护进程之前）；普通启动路径不变。
      —— 入口顶部的 `prepareStandaloneProcess` / `startWorkerHeartbeat` / `installUnexpectedQuitGuard` 在
      无 mode、无 worker 环境时均为空操作；`--uninstall` 不会进入 `default` 分支或 `openSettingWindow()`。

## 2. 测试

- [x] 2.1 新增 `uninstall-pre-process.test.ts`：命令顺序（`/IM` + PID 过滤 → 5000ms → `/F /IM`）、默认映像名、
      自定义映像名、优雅阶段失败仍强制、非 Windows 不调用、默认退出码 0。
      —— 8 条用例通过（`pnpm exec vitest run packages/ui/src/main/features/uninstall-pre-process.test.ts`）。
- [x] 2.2 运行该单测与 `pnpm --filter geekgeekrun-ui typecheck:node`；确认无新增类型错误。
      —— `pnpm verify:typecheck-ratchet`：当前 93 / 基线 93，未超基线；新文件无类型错误。

## 3. 打包配置

- [x] 3.1 `packages/ui/scripts/nsis-product.json` 增加 `preUninstallArgs` / `preUninstallTimeoutMs`，
      更新 `uninstallDoneUrl` 为卸载调查讨论页。
      —— `preUninstallArgs: "--uninstall"`、`preUninstallTimeoutMs: 60000`、
      `uninstallDoneUrl` 指向 `discussions/new?category=uninstall-survey`。
- [x] 3.2 `packages/ui/scripts/build-nsis-installer.ps1` 把 `build-info.json` 的 `buildVersion` / `buildHash`
      合并进临时产品配置；不改变现有产物命名与签名策略。
      —— 临时 JSON 传给 NSIS 构建，构建结束后删除；`-ProductVersion` 与产物命名保持原样。

## 4. 校验与收尾

- [x] 4.1 `openspec validate uninstall-pre-process --strict` 通过。
- [x] 4.2 `pnpm --filter geekgeekrun-ui build` 通过（electron-vite，10.95s），确认入口与动态/静态导入可打包。
- [x] 4.3 在 tasks.md 记录实际做法、未验证项与后续入口。
      —— **未验证项**：没有对真实安装后的 `geekgeekrun.exe --uninstall` 执行进程停止联调（安装器侧的
      specs/008 尚未合入本分支的 `geekgeekrun` 流程）。下次联调时：打包产品 → 启动 UI + 守护进程 →
      运行 `geekgeekrun.exe --uninstall` → 断言 UI/守护进程/同名子进程在 5 秒后消失，安装器继续删除。
      归档前建议补这一条人工验收。
