## Why

当前 `release-publish.yml` 在四平台打包后直接上传安装包并发布：单元测试跑的是开发源码（Vitest），打包出的生产产物从未经过 E2E 启动验证，出现「打包能成但应用起不来」的问题会在发布后才暴露。需要把 E2E 作为打包后的门禁，在各自平台构建完成后、`publish` 之前运行，针对真正的 unpacked 生产包做验证。

## What Changes

- 在 `release-publish.yml` 的三个平台构建 job（`build_windows`、`build_macos`、`build_linux`）中，**各自平台构建/打包完成后、上传产物之前**加入 E2E 步骤：
  - 安装 Playwright 测试用浏览器（`chromium`、`firefox`，供 `anti-detection.spec.ts` 使用）；
  - 运行 `pnpm test:e2e`，fixture 自动使用该 job 刚生成的 unpacked 打包可执行文件（Windows `dist/win-unpacked/geekgeekrun.exe`、macOS `dist/mac*/GeekGeekRun.app`、Linux `dist/linux-unpacked/geekgeekrun*`）；
  - Linux 额外安装 `xvfb` 及运行依赖并用 `xvfb-run --auto-servernum pnpm test:e2e` 提供虚拟显示。
- `publish` 的依赖关系保持不变（依赖三个 build job），因此任一平台 E2E 失败会使该 build job 失败，`publish` 不运行，不会快进 `master`、打 tag 或创建 Release；发布分支保留。
- 更新 `ui-release` 规范（新增 E2E 门禁要求）、`CLAUDE.md` 发布说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui-release`: 新增「Release Publish 打包后 E2E 门禁」要求：四平台构建完成后在各自 runner 上针对 unpacked 生产包运行 E2E，失败阻止产物上传与发布。

## Impact

- 修改 `.github/workflows/release-publish.yml` 的 `build_windows` / `build_macos` / `build_linux`（新增 Playwright 浏览器安装与 E2E 步骤；Linux 增加 xvfb 安装与运行包装）。
- 更新 `CLAUDE.md` 发布说明。
- 不修改应用源码、E2E 用例与 `playwright.config.ts`；不增加 secrets（构建 job 原有 GTAG secrets 不变）。
- 发布 CI 耗时与 macOS/Windows runner 用量会明显增加（全量 E2E 串行）。
