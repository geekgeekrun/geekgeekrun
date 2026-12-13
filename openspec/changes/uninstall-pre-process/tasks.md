## 1. 预卸载命令

- [ ] 1.1 新增 `packages/ui/src/main/features/uninstall-pre-process.ts`：Windows 两级 taskkill、5 秒等待、
      非 Windows 直接返回、可注入依赖；强制阶段结束后 `exit(0)`。
- [ ] 1.2 在 `packages/ui/src/main/index.ts` 的 async 入口最前面处理 `--uninstall`（在 `--mode` 分发、单实例锁、
      窗口与守护进程之前）；普通启动路径不变。

## 2. 测试

- [ ] 2.1 新增 `uninstall-pre-process.test.ts`：命令顺序（`/IM` + PID 过滤 → 5000ms → `/F /IM`）、默认映像名、
      自定义映像名、优雅阶段失败仍强制、非 Windows 不调用、默认退出码 0。
- [ ] 2.2 运行该单测与 `pnpm --filter geekgeekrun-ui typecheck:node`；确认无新增类型错误。

## 3. 打包配置

- [ ] 3.1 `packages/ui/scripts/nsis-product.json` 增加 `preUninstallArgs` / `preUninstallTimeoutMs`，
      更新 `uninstallDoneUrl` 为卸载调查讨论页。
- [ ] 3.2 `packages/ui/scripts/build-nsis-installer.ps1` 把 `build-info.json` 的 `buildVersion` / `buildHash`
      合并进临时产品配置；不改变现有产物命名与签名策略。

## 4. 校验与收尾

- [ ] 4.1 `openspec validate uninstall-pre-process --strict` 通过。
- [ ] 4.2 `pnpm --filter geekgeekrun-ui build`（或至少 main 进程构建）通过，确认动态 import 与入口可打包。
- [ ] 4.3 在 tasks.md 记录实际做法、未验证项（如无真实安装器联调时的说明）与后续入口。
