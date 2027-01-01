## Why

现有 UI 发布流程由 `ui-v*` tag 推送触发 `release-ui.yml`：不跑任何测试与 CI 门槛、不校验 tag 与版本号一致、只发 `prerelease: true` 且发布说明写死为占位文案（App 内更新器只认非 prerelease，等于发布对客户端不可见），本地 `release-new-version.mjs` 还只推 tag 不推分支、`git add -A` 会卷入无关文件。需要把发布收敛为「`releasing/ui-vX.Y.Z` 分支触发一条带测试与构建门禁的流水线，全绿后自动合入 master、打 tag 并发布」。

## What Changes

- 重写本地发布命令 `pnpm --filter geekgeekrun-ui release`：要求干净的 `dev` 分支并快进到最新 `origin/dev` → 创建 `releasing/ui-vX.Y.Z` → 合入最新 `origin/master`（已最新则跳过；冲突则中止、清理分支并报错）→ 升版本号（同步 `packages/ui/package.json` 与 `build-info.json`）一次提交 → 推送发布分支触发 `release-ci`。
- 新增 `.github/workflows/release-ci.yml`，由 `releasing/ui-v*` 分支推送触发：
  - 校验分支名严格为 `releasing/ui-v<X.Y.Z>` 且与 `packages/ui/package.json` 版本一致；
  - 三平台四架构矩阵（Windows x64、Linux x64、macOS x64、macOS arm64）跑静态校验与单测，覆盖率门槛只在 ubuntu 判定，汇总为规范要求的状态检查 `verify`；
  - `verify` 通过后构建四个平台的安装产物；
  - 全部构建成功后由 publish job 以 `GITHUB_TOKEN` 快进 `master`、创建 `ui-vX.Y.Z` tag 与正式 GitHub Release（非 prerelease，附自动生成的发布说明）、上传全部产物，最后删除 `releasing/*` 分支；
  - 任一步失败不合入、不打 tag、不发布，保留发布分支便于重跑。
- 移除旧的 tag 触发工作流 `release-ui.yml` 与旧的发布版本脚本路径；`ci.yml` 维持 push 仅 `master`/`dev`，确保 `releasing/*` 分支推送只触发 `release-ci`。
- 更新 `CLAUDE.md` 的发布说明。

## Capabilities

### New Capabilities

- `ui-release`: UI 发布分支命名与本地发布命令、`release-ci` 触发与测试门禁（`verify` 状态检查）、四平台产物构建、自动快进 master 与 tag/release 发布、失败与重跑语义。

### Modified Capabilities

（无）

## Impact

- 新增 `.github/workflows/release-ci.yml`；删除 `.github/workflows/release-ui.yml`。
- 重写 `packages/ui/scripts/release-new-version.mjs`、`packages/ui/scripts/steps/release-version.mjs`、`packages/ui/scripts/steps/increase-package-version.mjs` 及相关单测。
- `.github/workflows/ci.yml` 的触发范围（push 仅 master/dev）是前提，由分支 `ci/restrict-push-triggers` 携带。
- master 分支规则集需启用 `Require status checks to pass`（必填 `verify`）、`Restrict deletions`、`Block force pushes`，且不开 PR 规则、bypass 留空。
- 不改变 App 内更新器代码与发布产物格式；不涉及 daemon、数据库与业务逻辑。
