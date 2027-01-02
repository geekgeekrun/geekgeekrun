## 1. build job 改造（上传 unpacked artifact、移除内联 E2E）

- [ ] 1.1 `build_windows`：删除 `Install Playwright browsers`、`Run E2E tests against packaged app` 步骤；在 NSIS 打包后 `tar -czf packages/ui/dist/unpacked-windows-x64.tar.gz -C packages/ui/dist win-unpacked` 并上传 `unpacked-geekgeekrun-ui-windows-x64-<sha>`（`retention-days: 1`）。
- [ ] 1.2 `build_macos`：删除内联 E2E 步骤；定位 `GeekGeekRun.app` 所在目录并 `tar -czf` 归档为 `unpacked-macos-<arch>.tar.gz`，上传 `unpacked-geekgeekrun-ui-macos-<arch>-<sha>`（`retention-days: 1`）。
- [ ] 1.3 `build_linux`：删除 xvfb 安装、Playwright 安装与 E2E 步骤；`tar -czf packages/ui/dist/unpacked-linux-x64.tar.gz -C packages/ui/dist linux-unpacked` 并上传 `unpacked-geekgeekrun-ui-linux-x64-<sha>`（`retention-days: 1`）。

## 2. 新增独立 E2E job

- [ ] 2.1 新增 `e2e_windows`（`needs: build_windows`，`windows-2022`）：checkout → setup node/pnpm/patch → `pnpm i --force` → 下载并解压 unpacked artifact 到 `packages/ui/dist` → install Playwright chromium/firefox → `pnpm test:e2e`。
- [ ] 2.2 新增 `e2e_macos`（`needs: build_macos`，`macos-15-intel` x64 / `macos-15` arm64 矩阵）：同上下载对应 arch artifact，解压后运行 `pnpm test:e2e`。
- [ ] 2.3 新增 `e2e_linux`（`needs: build_linux`，`ubuntu-22.04`）：checkout/install → 下载解压 artifact → 安装 `xvfb` 与运行库 → `playwright install --with-deps chromium firefox` → `xvfb-run --auto-servernum pnpm test:e2e`。
- [ ] 2.4 `publish.needs` 增加 `e2e_windows`、`e2e_macos`、`e2e_linux`；用 YAML 解析校验 build job 不再含 E2E 步骤、unpacked artifact 上传/下载名称匹配、`publish.needs` 覆盖全部 E2E job。

## 3. 文档、规范与归档

- [ ] 3.1 更新 `CLAUDE.md` 发布说明：E2E 是 build 之后的独立 `e2e_*` job，通过 unpacked artifact 获取产物。
- [ ] 3.2 `openspec validate e2e-artifact-jobs --strict` 通过；YAML 解析校验通过；归档变更（`openspec archive e2e-artifact-jobs --yes`）并单独提交。
