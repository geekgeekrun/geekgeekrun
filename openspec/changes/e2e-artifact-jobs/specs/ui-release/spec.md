## MODIFIED Requirements

### Requirement: Release Publish 打包后 E2E 门禁

`Release Publish` MUST 把 E2E 门禁实现为独立的 `e2e_windows`、`e2e_macos`（x64 与 arm64 矩阵）、`e2e_linux` job，而不是内联在 build job 内。三个 build job（`build_windows`、`build_macos`、`build_linux`）MUST 在各自构建/打包完成后，把 electron-builder 产出的 unpacked 应用目录归档（`tar.gz`，保留符号链接与可执行权限）并上传为独立 artifact（`unpacked-geekgeekrun-ui-<平台/架构>-<sha>`，短保留期）；安装包 artifact 的上传保持不变。build job MUST NOT 运行 E2E 或安装 E2E 专用依赖（Playwright 浏览器、xvfb）。

`e2e_windows`（`needs: build_windows`）、`e2e_macos`（`needs: build_macos`，x64/arm64 矩阵）、`e2e_linux`（`needs: build_linux`）MUST 在各自平台 runner 上下载对应 unpacked artifact 并解压回 `packages/ui/dist/` 下的平台目录，安装依赖与 Playwright 浏览器（`chromium`、`firefox`，供 `anti-detection.spec.ts` 使用），然后运行完整 `pnpm test:e2e`。E2E MUST 针对该 unpacked 生产包启动应用（由 E2E fixture 在 `packages/ui/dist/` 中解析出的打包可执行文件），MUST NOT 依赖开发服务器或裸 electron 运行模式，MUST NOT 在 E2E job 内重新构建应用。Linux E2E job MUST 安装 `xvfb` 及 Electron 运行所需系统库，并在虚拟显示（`xvfb-run --auto-servernum`）下运行 E2E；Windows 与 macOS 直接在 runner 桌面环境运行。

`publish` MUST 依赖 `e2e_windows`、`e2e_macos`、`e2e_linux` 全部成功；任一平台 E2E job 失败 MUST 使 `publish` 不运行（不快进 `master`、不创建 tag/Release、不删除发布分支）。所有平台构建与 E2E 成功后才允许进入 `publish`。

#### Scenario: 四平台打包后 E2E 全部通过

- **WHEN** `Release Publish` 的 `build_windows`、`build_macos`（x64、arm64）、`build_linux` 各自构建出安装包并上传 unpacked artifact，随后 `e2e_windows`、`e2e_macos`（x64、arm64）、`e2e_linux` 下载对应 artifact 并运行 `pnpm test:e2e` 全部通过
- **THEN** 三个平台安装包 artifact 已上传
- **AND** `publish` 在 `verify`、所有平台构建与所有 E2E job 成功后执行

#### Scenario: 某平台 E2E 失败阻断发布

- **WHEN** 任一 `e2e_*` job 中的 `pnpm test:e2e` 失败
- **THEN** 该 E2E job 失败
- **AND** `publish` 不运行，`master`、tag 与 Release 均不更新，发布分支保留

#### Scenario: E2E 针对真实 unpacked 生产包运行

- **WHEN** 平台 E2E job 执行 E2E
- **THEN** 它使用 build job 上传的 unpacked artifact 解压出的打包可执行文件（如 Windows 的 `dist/win-unpacked/geekgeekrun.exe`、macOS 的 `dist/mac*/GeekGeekRun.app`、Linux 的 `dist/linux-unpacked/geekgeekrun*`）
- **AND** 不使用 `pnpm dev` 开发服务或「裸 electron + electron-vite out」的退化启动模式

#### Scenario: Linux 在虚拟显示下运行 E2E

- **WHEN** `e2e_linux` 执行 E2E
- **THEN** 该 job 安装 `xvfb` 与运行库、安装 Playwright 浏览器，并以 `xvfb-run --auto-servernum pnpm test:e2e` 运行
- **AND** `publish` 仅在包括该 job 在内的所有依赖通过后执行

#### Scenario: E2E 作为独立 job 通过 artifact 获取产物

- **WHEN** `Release Publish` 运行
- **THEN** Actions 流水线图中 build job 之后存在独立的 `e2e_windows`、`e2e_macos`、`e2e_linux` 节点，分别 `needs` 对应 build job
- **AND** build job 只上传安装包与 unpacked artifact，不执行 E2E；E2E job 不重新构建应用，只下载 artifact 并运行测试
