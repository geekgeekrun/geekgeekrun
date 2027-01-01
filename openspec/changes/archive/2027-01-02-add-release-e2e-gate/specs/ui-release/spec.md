## ADDED Requirements

### Requirement: Release Publish 打包后 E2E 门禁

`Release Publish` MUST 在 `build_windows`、`build_macos`（x64 与 arm64 矩阵）、`build_linux` 三个平台的构建任务中，**各自平台产出打包后的 unpacked 应用之后、上传产物之前**，在同一 runner 上运行完整 E2E 测试套件（`pnpm test:e2e`）。E2E MUST 针对该平台刚打出的 unpacked 生产包启动应用（由 E2E fixture 在 `packages/ui/dist/` 中解析出的打包可执行文件），MUST NOT 依赖开发服务器或裸 electron 运行模式。

每个平台的构建任务 MUST 在运行 E2E 前安装 E2E 所需的 Playwright 浏览器（`chromium` 与 `firefox`，供 `anti-detection.spec.ts` 使用）。Linux 平台 MUST 安装 `xvfb` 及 Electron 运行所需系统库，并在虚拟显示（`xvfb-run --auto-servernum`）下运行 E2E；Windows 与 macOS 直接在 runner 桌面环境运行。

任一平台的 E2E 失败 MUST 使对应构建任务失败，并且 MUST NOT 上传该平台产物、MUST NOT 运行 `publish`（不快进 `master`、不创建 tag/Release、不删除发布分支）。所有平台 E2E 与构建成功后才允许进入 `publish`。

#### Scenario: 四平台打包后 E2E 全部通过

- **WHEN** `Release Publish` 的 `build_windows`、`build_macos`（x64、arm64）、`build_linux` 各自构建出 unpacked 打包产物，并在该产物上运行 `pnpm test:e2e` 全部通过
- **THEN** 各平台继续上传安装包产物
- **AND** `publish` 在 `verify` 与所有平台构建/E2E 成功后执行

#### Scenario: 某平台 E2E 失败阻断发布

- **WHEN** 任一平台构建任务中的 `pnpm test:e2e` 失败
- **THEN** 该构建任务失败，不再上传该平台产物
- **AND** `publish` 不运行，`master`、tag 与 Release 均不更新，发布分支保留

#### Scenario: E2E 针对真实 unpacked 生产包运行

- **WHEN** 平台构建任务执行 E2E
- **THEN** E2E 启动的是该任务 `electron-builder` 产出的打包可执行文件（如 Windows 的 `dist/win-unpacked/geekgeekrun.exe`、macOS 的 `dist/mac*/GeekGeekRun.app`、Linux 的 `dist/linux-unpacked/geekgeekrun*`）
- **AND** 不使用 `pnpm dev` 开发服务或「裸 electron + electron-vite out」的退化启动模式

#### Scenario: Linux 在虚拟显示下运行 E2E

- **WHEN** `build_linux` 执行 E2E
- **THEN** 该 job 安装 `xvfb` 与运行库、安装 Playwright 浏览器，并以 `xvfb-run --auto-servernum pnpm test:e2e` 运行
- **AND** 产物上传与 `publish` 仅在其通过后继续
