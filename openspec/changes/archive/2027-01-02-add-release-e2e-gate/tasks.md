## 1. 接入 E2E 门禁

- [x] 1.1 在 `release-publish.yml` 的 `build_windows` 中，于 `Package installer with NSIS Modern UI` 之后、`Upload artifact` 之前加入 Playwright 浏览器安装（`pnpm exec playwright install chromium firefox`）与 `pnpm test:e2e` 步骤。
- [x] 1.2 在 `build_macos` 中，于 `Build`（`build:make-dist-for-current-platform`）之后、`Upload artifact` 之前加入同样的浏览器安装与 `pnpm test:e2e` 步骤。
- [x] 1.3 在 `build_linux` 中，于 `Build` 之后、`Upload artifact` 之前加入 `xvfb` 与系统依赖安装、`pnpm exec playwright install --with-deps chromium firefox`，以及 `xvfb-run --auto-servernum pnpm test:e2e` 步骤。
- [x] 1.4 用 YAML 解析校验 `release-publish.yml`：三个 build job 的 E2E 步骤均位于构建之后、上传产物之前，`publish.needs` 覆盖全部 build job。

## 2. 文档与规范

- [x] 2.1 更新 `CLAUDE.md` 发布说明：补充 Release Publish 各平台构建后运行 E2E 门禁、Linux 使用 xvfb 的说明。

## 3. 校验与归档

- [x] 3.1 运行 `openspec validate add-release-e2e-gate --strict`、YAML 解析校验；devbox 运行 `pnpm test:unit`（仅文档/workflow 变更，确认不回归）。（devbox：288 测试文件 / 2967 passed / 13 skipped）
- [x] 3.2 归档变更（`openspec archive add-release-e2e-gate --yes`）并单独提交。
