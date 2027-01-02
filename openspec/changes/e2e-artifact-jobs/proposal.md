## Why

当前 `release-publish.yml` 把 E2E 作为三个平台 build job 内部的步骤运行，Actions 流水线图上看不到独立的 E2E 节点：E2E 失败只表现为对应 build 节点红灯，且要重跑 E2E 必须重新执行整个构建/打包，build job 也被迫安装 Playwright 浏览器与 xvfb 依赖。希望把 E2E 拆成独立的 `e2e_*` job（方案 A）：build job 只构建打包并上传 unpacked 产物 artifact，E2E job 下载该 artifact 运行，`publish` 依赖全部 E2E job。

## What Changes

- `build_windows` / `build_macos`（x64、arm64 矩阵）/ `build_linux`：
  - 移除内部的 Playwright 浏览器安装、xvfb 安装与 `pnpm test:e2e` 步骤；
  - 打包完成后把 unpacked 应用打成 `tar.gz`（保留 macOS `.app` 的符号链接与可执行权限、Linux 可执行位）并上传为独立 artifact（`unpacked-geekgeekrun-ui-<平台/架构>-<sha>`，`retention-days: 1`）；安装包 artifact 名称与上传保持不变。
- 新增三个独立 E2E job：
  - `e2e_windows`（`needs: build_windows`，`windows-2022`）；
  - `e2e_macos`（`needs: build_macos`，`macos-15-intel` x64 / `macos-15` arm64 矩阵）；
  - `e2e_linux`（`needs: build_linux`，`ubuntu-22.04`）。
  每个 E2E job 自行 checkout、安装依赖与 Playwright 浏览器（Linux 额外安装 xvfb 与运行库并用 `xvfb-run --auto-servernum`），下载并解压对应 unpacked artifact 到 `packages/ui/dist/`，再运行完整 `pnpm test:e2e`。
- `publish` 的 `needs` 增加 `e2e_windows`、`e2e_macos`、`e2e_linux`；任一 E2E job 失败不发布。
- 更新 `ui-release` 规范（「Release Publish 打包后 E2E 门禁」改为独立 job + artifact 传递）与 `CLAUDE.md` 发布说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui-release`: 打包后 E2E 门禁改为独立 `e2e_*` job，通过 unpacked artifact 在 job 间传递产物；失败阻断 `publish`。

## Impact

- 修改 `.github/workflows/release-publish.yml`：三个 build job 去掉 E2E 步骤并新增 unpacked 归档/上传；新增 `e2e_windows` / `e2e_macos` / `e2e_linux`；`publish.needs` 增加 E2E job。
- 更新 `CLAUDE.md` 发布说明。
- 不修改应用源码、E2E 用例与 `playwright.config.ts`；不增加 secrets。
- 发布 CI 会增加 unpacked artifact 的上传/下载（数百 MB 级）与 4 个 E2E runner 的依赖安装/浏览器下载时间。
