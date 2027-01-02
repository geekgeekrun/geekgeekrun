## Context

见 `proposal.md` 的 Why。当前 `release-publish.yml`（dev `fe50745e` 之后）中三个 build job 在构建完成后于同一 runner 上安装 Playwright 浏览器并运行 `pnpm test:e2e`；`publish.needs` 为 `validate, verify, build_windows, build_macos, build_linux`。E2E fixture 会扫描 `packages/ui/dist/` 找当前平台的 unpacked 可执行文件，也支持 `GGR_E2E_APP_PATH`。GitHub Actions 各 job 是独立 runner，必须通过 artifact 传递 unpacked 产物。

## Goals / Non-Goals

**Goals:**

- 流水线图中出现独立 `e2e_windows` / `e2e_macos` / `e2e_linux` 节点，位于对应 build job 之后、`publish` 之前。
- build job 不再承担 E2E 依赖（Playwright 浏览器、xvfb）与 E2E 执行；安装包在 build 完成即上传。
- E2E 仍针对 build job 产出的同一份 unpacked 生产包运行；任一 E2E 失败阻断 `publish`。

**Non-Goals:**

- 不改变版本校验、单测 `test` 矩阵、`verify` 检查、`publish` 发布逻辑（快进 master、tag、prerelease Release、删除分支）。
- 不修改 E2E 用例/配置；不优化 artifact 传输方式（仍走 GitHub artifact）。
- 不让 E2E job 重新构建应用（避免双倍构建与产物不一致）。

## Decisions

### D1：build job 上传 unpacked 产物为 tar.gz artifact

- Windows：在 `Package installer with NSIS Modern UI` 之后，`shell: bash` 执行 `tar -czf packages/ui/dist/unpacked-windows-x64.tar.gz -C packages/ui/dist win-unpacked`，上传 artifact `unpacked-geekgeekrun-ui-windows-x64-<sha>`。
- macOS：定位 `packages/ui/dist` 下 `GeekGeekRun.app` 的父目录（`mac` 或 `mac-arm64`），`tar -czf packages/ui/dist/unpacked-macos-<arch>.tar.gz -C packages/ui/dist <父目录>`，复制该父目录（保留 `.app` 内部符号链接与可执行位）；上传 `unpacked-geekgeekrun-ui-macos-<arch>-<sha>`。
- Linux：`tar -czf packages/ui/dist/unpacked-linux-x64.tar.gz -C packages/ui/dist linux-unpacked`；上传 `unpacked-geekgeekrun-ui-linux-x64-<sha>`。
- 所有 unpacked artifact 设 `retention-days: 1`（只在本次 run 内供 E2E job 下载，避免长期占用存储）；安装包 artifact 名称/路径不变（`binary-geekgeekrun-ui-*`，`publish` 的下载 pattern 不受影响）。

理由：tar 保留 macOS `.app` bundle 的符号链接/权限与 Linux 可执行位；直接传目录或 zip 可能破坏 app bundle 或丢失执行权限。Windows 用 Git Bash 自带的 `tar`，三平台统一用 tar.gz 解压命令。

### D2：新增独立 `e2e_*` job

- `e2e_windows`：`needs: build_windows`，`runs-on: windows-2022`。
- `e2e_macos`：`needs: build_macos`，复用 `macos-15-intel`(x64) / `macos-15`(arm64) 矩阵，`name: e2e_macos (${{ matrix.platform.arch }})`。
- `e2e_linux`：`needs: build_linux`，`runs-on: ubuntu-22.04`。

每个 E2E job 步骤（无写权限需求，继承顶层 `contents: read`）：

1. Checkout source（默认 shallow；E2E 只需源码中的 `e2e/`、`playwright.config.ts` 等）；
2. Setup Node 20.16.0、安装 pnpm 8.15.9（Windows 保留 `Patch pnpm` 步骤）、`pnpm i --force`（为测试运行器安装依赖；不执行应用构建）；
3. 下载对应 `unpacked-geekgeekrun-ui-*` artifact 到 `packages/ui/dist`，用 `tar -xzf` 解压到 `packages/ui/dist`，还原出 `win-unpacked` / `mac[-arm64]/GeekGeekRun.app` / `linux-unpacked`（fixture 自动扫描，无需设置 `GGR_E2E_APP_PATH`）；
4. 安装 E2E 所需 Playwright 浏览器（`chromium`、`firefox`；Linux 用 `--with-deps`），Linux 额外 `apt-get install -y xvfb libgtk-3-0 libnss3 libgbm1 libasound2`；
5. 运行完整 `pnpm test:e2e`（Linux 为 `xvfb-run --auto-servernum pnpm test:e2e`）。

E2E job 不注入 `VITE_APP_GTAG_*` 构建 secrets（无需构建）；`PUPPETEER_SKIP_DOWNLOAD: 'true'` 避免重复下载 Chromium。

### D3：`publish.needs` 增加 E2E job，失败语义不变

`publish.needs` 改为 `[validate, verify, build_windows, build_macos, build_linux, e2e_windows, e2e_macos, e2e_linux]`。任一平台 E2E job 失败 ⇒ 该项 `needs` 不成功 ⇒ `publish` 不运行，`master`/tag/Release 不变、发布分支保留；安装包 artifact 已在 build job 上传（可供排查），但不会被 `publish` 下载发布。

## Risks / Trade-offs

- [unpacked artifact 体积较大（数百 MB × 4），上传/下载耗时与存储配额] → `retention-days: 1` 自动清理；仅发布时触发；接受开销。若体积超限或过慢，可退回 build job 内 E2E 或改 tar 压缩级别。
- [macOS `.app` 经 artifact 传输后符号链接/权限/签名损坏导致无法启动] → 使用 `tar.gz` 打包并解压；首次实跑观察，若 sign/权限问题可改用 `ditto` 归档或调整解压步骤。
- [E2E job 需要重新 `pnpm i --force`，四个 runner 额外安装依赖/browser] → E2E 失败可单独重跑且不重复构建；成本换可读性与隔离。可后续缓存 pnpm store 优化。
- [Windows runner 归档/解压依赖 Git Bash 的 `tar`] → GitHub windows-2022 自带 Git Bash 与 tar；YAML 解析校验步骤命令，首次发布实跑确认。
- [E2E job 内 `pnpm i --force` 会触发 root postinstall 构建 daemon/sqlite/mcp 等，耗时略高] → 可接受；不改为 `--ignore-scripts` 以免 Electron 包无法解析。

## Migration Plan

1. 在 `feature/release-e2e-gate` 分支上实现 workflow 与规范更新，YAML 解析校验通过。
2. 合入 `dev` 并在下一次发布进入 `master`；观察独立 E2E 节点及 artifact 传递。
3. 回滚：恢复为 build job 内联 E2E 的 `release-publish.yml` 提交即可，不影响已发布版本。
