## Why

当前发布流程要求本地发布命令修改 `packages/ui/package.json` 与 `build-info.json` 并做一次本地提交后推送；希望版本号升级改由远端（GitHub Actions）完成，本地不再改文件、不再产生 release 提交。同时发布分支名目前写死 `releasing/ui-v<X.Y.Z>`，未来还会发布 `releasing/cli-vX.Y.Z`、`releasing/core-vX.Y.Z`、`releasing/lib-vX.Y.Z`、`releasing/lib-a-b-c-vX.Y.Z` 等多组件（组件名可能含连字符），需要统一的分支语法与组件白名单。

## What Changes

- 引入**发布组件注册表**作为唯一来源：组件名（kebab-case，允许连字符）→ 该组件版本源 `package.json`（及可选 `build-info.json`）；当前只注册 `ui`，未来按需增加 `cli` / `core` / `lib` / `lib-a-b-c` 等。
- 发布分支名统一为 `releasing/<component>-v<X.Y.Z>`，tag 统一为 `<component>-v<X.Y.Z>`；`release-ci` 由 `releasing/*` 分支推送触发，并增加内部使用的 `workflow_dispatch` 触发。未注册组件或非法分支名在 validate 阶段拒绝。
- **本地发布命令不再修改版本文件、不再本地提交**：只读计算目标版本，创建/合入 master/推送 `releasing/<component>-v<X.Y.Z>`；目标版本通过分支名传给远端。命令支持 `--component`（默认 `ui`）。
- `release-ci` 新增 `bump` job：首次推送时（分支版本 > `package.json` 版本）由远端写入该组件的版本文件并提交 `chore(release): <component>-v<X.Y.Z>`，以 `GITHUB_TOKEN` 推回发布分支，再通过 `workflow_dispatch`（`GITHUB_TOKEN` 的例外）在发布分支上触发第二轮 run；第二轮 run 版本已一致，正常执行测试、`verify`、构建与发布，使 `verify` 检查挂在远端 bump 提交上，满足 master 规则集。
- 发布阶段（快进 master、tag、Release、删除分支）泛化为使用 `<component>` 与 `<component>-v<X.Y.Z>`；四平台构建仍为 UI 组件，其他组件构建后续按需扩展。
- 文档与 OpenSpec 同步；说明 `workflow_dispatch` 需要 workflow 文件位于默认分支 `master` 的一次性迁移前提。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui-release`: 发布分支名组件化与注册表白名单、本地发布命令去掉本地版本提交、新增远端版本升级与 `workflow_dispatch` 二次触发、发布阶段按组件生成 tag/删除分支、verify 检查挂在远端 bump 提交上。

## Impact

- 新增 `scripts/release-components.mjs`（组件注册表与版本/分支名解析）与 `scripts/release-ci.mjs`（CI 校验与 bump CLI）及单测；`vitest.config.ts` 纳入根 `scripts` 测试。
- 修改 `.github/workflows/release-ci.yml`：触发改为 `releasing/*` + `workflow_dispatch`，新增 `bump` job（`contents: write` + `actions: write`），后续 job 按 validate 输出状态门控，publish 使用组件的 tag/branch 删除。
- 修改 `packages/ui/scripts/release-new-version.mjs`、`packages/ui/scripts/steps/release-flow.mjs`、`packages/ui/scripts/steps/increase-package-version.mjs`（移除本地 bump/commit，版本计算与分支命名走注册表）及相关单测。
- 更新 `CLAUDE.md` 发布说明。
- 不涉及 daemon、数据库与业务逻辑；不改变 UI 产物命名与 App 更新器行为。
