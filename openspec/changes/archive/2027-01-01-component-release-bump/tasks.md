## 1. 组件注册表与共享版本/分支逻辑

- [x] 1.1 新增 `scripts/release-components.mjs`：`RELEASE_COMPONENTS`（当前仅 `ui`）、`getReleaseComponent`、`parseReleaseBranchName`、`releaseBranchName`、`releaseTagName`、`isReleaseVersion`、`compareVersions`、`computeNextVersion`、`buildBumpedArtifacts`、`classifyReleaseBranch`、`bumpComponentVersion`；断言 `releasing/lib-a-b-c-v1.2.3` 解析为 `lib-a-b-c` / `1.2.3`，未注册组件与非法版本被拒绝。
- [x] 1.2 新增 `scripts/release-components.test.mjs` 并让 `vitest.config.ts` 的 node project 纳入根 `scripts/**/*.{test,spec}.mjs`；覆盖解析表、版本三态判定、bump 只写目标文件与 build-info 字段更新。
- [x] 1.3 改造 `packages/ui/scripts/steps/increase-package-version.mjs` 复用 `scripts/release-components.mjs`（保留 `build-nsis-installer.ps1 -BumpVersion` 可用）；更新既有单测通过。

## 2. 本地发布命令去掉本地升版本

- [x] 2.1 修改 `packages/ui/scripts/steps/release-flow.mjs`：`prepareRelease` 增加 `component`（默认 `ui`），目标版本只读计算，删除本地 bump/暂存/commit，只创建并合并发布分支后推送；保留冲突中止清理、同名分支/tag 检查、未注册组件拒绝。
- [x] 2.2 更新 `packages/ui/scripts/release-new-version.mjs`：支持 `--component <name>` / `--component=<name>`（默认 `ui`），保留 `patch|minor|major|X.Y.Z` 与交互选择。
- [x] 2.3 更新 `packages/ui/scripts/steps/release-flow.test.mjs`：断言不修改文件、不 `git add`/`git commit`、只推 `releasing/<component>-v<ver>`；覆盖未注册组件与含连字符组件名的分支/ tag 命名；单测通过。

## 3. release-ci 远端 bump 与二次触发

- [x] 3.1 新增 `scripts/release-ci.mjs`：`validate` 输出 `component/version/tag/state/package_json/build_info`；`bump <component> <version>` 调用 `bumpComponentVersion`；带单测覆盖 CLI 行为。
- [x] 3.2 修改 `.github/workflows/release-ci.yml`：触发改为 `push.branches: ['releasing/*']` + `workflow_dispatch`；concurrency 改为 `release`；validate 增加 setup-node 与 `node scripts/release-ci.mjs validate` 输出；新增 `bump` job（`contents: write` + `actions: write`，tag 存在即失败，写文件、只暂存版本文件、提交 `chore(release): <tag>`、推回发布分支、`gh workflow run` 自触发第二轮）。
- [x] 3.3 下游 `test` / `verify` 增加 `if: needs.validate.outputs.state == 'bumped'`，`needs` 接上 `bump`；`publish` 使用 validate 输出的 `component/version/tag`，删除分支改为 `releasing/<component>-v<version>`；YAML 解析校验通过且 job 依赖/权限符合预期。

## 4. 文档与校验

- [x] 4.1 更新 `CLAUDE.md` 发布说明：新分支语法与 `--component`、本地不再改版本文件、远端 bump + 二次触发、`workflow_dispatch` 需在 master 上的迁移前提。
- [x] 4.2 devbox 运行新增/修改单测、`verify:modules`、`verify:worker-clean`、`verify:typecheck-ratchet`、`pnpm test:unit` 全部通过。（发布脚本相关 3 文件 / 63 用例通过；全量 288 文件 / 2967 passed / 13 skipped；覆盖率行 85.44%；`node scripts/release-ci.mjs validate` 冒烟输出正确，未注册组件报错）
- [x] 4.3 `openspec validate component-release-bump --strict` 通过后归档并单独提交。
