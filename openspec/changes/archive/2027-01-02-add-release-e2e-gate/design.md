## Context

见 `proposal.md` 的 Why。当前 `release-publish.yml` 的 `build_windows` 先 `build:unpack` 再 NSIS 打包；`build_macos`（intel x64 / arm64 矩阵）与 `build_linux` 用 `build:make-dist-for-current-platform` 生成 dmg/deb，同时会在 `packages/ui/dist/` 留下 electron-builder 的 unpacked 应用目录。`e2e/fixtures/electron-app.ts` 会扫描 `packages/ui/dist/` 找到当前平台/架构的打包可执行文件并以 `_electron.launch` 启动（找不到时才退化为裸 electron，且该退化模式主窗口起不来）。`playwright.config.ts` 为 `workers: 1`、`fullyParallel: false`、单用例 60s。`e2e/anti-detection.spec.ts` 还需要 Playwright 自带 `chromium` 与 `firefox`。

## Goals / Non-Goals

**Goals:**

- E2E 在四平台构建 job 内、针对刚打出的 unpacked 生产包执行，且位于上传产物与 `publish` 之前，失败即阻断发布。
- 每个平台使用与 runner 原生 OS/架构匹配的打包产物，不跨平台拷贝大体积产物。
- 不改动 E2E 用例与应用的测试契约。

**Non-Goals:**

- 不把 E2E 加进日常 `ci.yml`，也不改发布前 `test` 矩阵里的单元测试。
- 不验证安装器安装/卸载流程（NSIS 向导、dmg 拖拽、deb 安装脚本），只验证 unpacked 生产包的应用行为。
- 不改造 E2E 用例或 `playwright.config.ts` 的超时/并发。
- 不引入 PAT、GitHub App 或新的外部服务。

## Decisions

### D1：E2E 步骤放在各平台 build job 内部，而不是独立 job

- `build_windows`：在 `Package installer with NSIS Modern UI` 之后、`Upload artifact` 之前加 E2E。
- `build_macos`：在 `Build`（`build:make-dist-for-current-platform`）之后、`Upload artifact` 之前加 E2E。
- `build_linux`：同 macOS，在 `Build` 之后、`Upload artifact` 之前加 E2E。

理由：unpacked 产物只存在于该 job 的 runner 文件系统上；独立 job 需要先把几百 MB 的 unpacked 目录作为 artifact 上传再下载，且必须精确匹配 runner OS/架构。放在 build job 内零传输成本，并且现有 `publish.needs` 已包含三个 build job，E2E 失败自然阻断发布。Windows 的 NSIS 安装包正是打包 `dist/win-unpacked`，E2E 与最终安装包共享同一份应用负载。

### D2：E2E 使用刚构建的 unpacked 包，不额外构建、不修改 fixture

各平台 build 步骤已产出 `packages/ui/dist/` 下的 unpacked 目录（Windows：`win-unpacked`；macOS：`mac`/`mac-arm64` 下的 `.app`；Linux：`linux-unpacked`）。`e2e/fixtures/electron-app.ts` 的 `findPackagedExecutable()` 会自动扫描并按 `process.arch` 优先匹配；无需设置 `GGR_E2E_APP_PATH`，也无需再跑一次 `build:unpack`。若某平台 electron-builder target 未留下预期的 unpacked 目录，则按失败处理并调整构建命令（保持 E2E 用的是真实打包产物而不是裸 electron 退化）。

### D3：各平台 E2E 命令与依赖

- 公共步骤（Windows / macOS / Linux 都做）：
  - `pnpm exec playwright install chromium firefox`（Linux 用 `--with-deps` 安装浏览器运行所需的系统库）；
  - `pnpm test:e2e`（Windows / macOS 直接跑；Linux 在 xvfb 下跑）。
- Linux 额外：
  - `sudo apt-get update && sudo apt-get install -y xvfb libgtk-3-0 libnss3 libgbm1 libasound2`；
  - `xvfb-run --auto-servernum pnpm test:e2e`。
- Windows / macOS 使用 GitHub-hosted runner 自带的桌面会话启动 Electron；若首次实跑发现某平台无法启动窗口，再针对该平台调整（例如改用更小的冒烟子集或调整环境），不预先跳过。
- 每个平台运行**完整** `pnpm test:e2e`（单 worker 串行），接受发布 CI 耗时变长；失败重跑可在 Actions 里单独重跑该 build job。

### D4：失败语义与发布顺序

E2E 步骤失败 ⇒ 该 build job 失败 ⇒ 其后的 `Upload artifact` 及 `publish`（`needs: validate, verify, build_windows, build_macos, build_linux`）不运行 ⇒ `master` / tag / Release 不变，发布分支保留。`publish` 本身与现有 `release-bump.yml` 不需要任何改动。

## Risks / Trade-offs

- [GitHub-hosted runner 无法启动 Electron GUI（尤其 macOS/Windows 无交互桌面，Linux sandbox）] → Linux 用 xvfb + 必要库；Windows/macOS 先按默认实现，首次发布实跑观察，失败则按平台调整（必要时增加 Electron 启动参数或缩减到冒烟用例），并在 PR/提交里说明。
- [全量 E2E 单 worker 串行 × 4 runner，耗时与 macOS 计费显著增加] → 这是发布专用门禁、触发频率低；接受成本。后续如需加速可拆分冒烟/全量或只在部分平台跑全量。
- [E2E 在慢 runner 上偶发超时/不稳定，阻塞发布] → 已在本轮前序修复中放宽 web 单测超时、消除固定等待；E2E 自身单用例 60s/expect 15s，首次实跑若有平台性抖动再针对性处理，不直接关闭门禁。
- [Playwright 浏览器下载占用时间与磁盘] → 每个 build job 下载 chromium+firefox；属必要成本（`anti-detection.spec.ts` 依赖），不改用例。
- [Linux 缺少 Electron 运行库导致启动失败] → 安装 xvfb + libgtk-3-0/libnss3/libgbm1/libasound2，并用 `--with-deps` 补齐 Playwright 所需依赖；实跑失败再补包。

## Migration Plan

1. 本分支实现 workflow 与规范更新，YAML 解析校验通过。
2. 合入 `dev`，随下一次发布进入 `master`。
3. 下一次发布触发 Release Publish 时观察四平台 E2E 结果；如某平台环境问题失败，修复 workflow 后重跑该 build job / 整个发布。
4. 回滚：恢复 `release-publish.yml` 到未加 E2E 步骤的版本即可，不影响已发布 tag/Release。
