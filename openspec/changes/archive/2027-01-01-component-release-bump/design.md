## Context

见 `proposal.md` 的 Why。相关现状：

- `openspec/specs/ui-release/spec.md` 已定义 `releasing/ui-vX.Y.Z` 分支触发 `release-ci`、本地命令本地升版本一次提交、四平台构建、`verify` 检查与自动快进 master/发布。
- `.github/workflows/release-ci.yml` 目前 `on.push.branches: ['releasing/ui-v*']`，`validate` 直接用 bash 正则并断言 `packages/ui/package.json` 与分支版本完全相等；`publish` 使用 `${{ needs.validate.outputs.version }}` / `tag` 并硬编码删除 `releasing/ui-v$VERSION`。
- `master` 是默认分支；规则集方案 A 必填检查 `verify`；`GITHUB_TOKEN` 推送不会触发新 workflow run，但 `workflow_dispatch` / `repository_dispatch` 是明确例外（GitHub 文档）。
- 运行中的 0.18.1 发布使用旧流程（本地 bump 提交）；新流程落地后需要一次性把带 `workflow_dispatch` 的 `release-ci.yml` 放到 `master` 上才能 dispatch。

## Goals / Non-Goals

**Goals:**

- 版本号升级与提交全部在远端完成，本地命令不修改文件、不产生本地 release 提交。
- 分支名与组件白名单统一：`releasing/<component>-v<X.Y.Z>`，支持连字符组件名（`lib-a-b-c`），未注册组件拒绝。
- 通过内部 `workflow_dispatch` 产生第二轮 run，使 `verify` 检查挂在远端 bump 提交上并满足 master 规则集。
- 本地与远端共用同一份组件注册表与版本/分支名解析逻辑，可单测。

**Non-Goals:**

- 不在本次为 `cli` / `core` / `lib` 等未来组件实现各自的构建/产物/发布内容；本次只注册 `ui`，注册表与命名语法预留扩展。
- 不改 App 内更新器（未来有其他组件 Release 时需要按 `ui-v` 前缀过滤，另开变更）。
- 不改四平台 UI 构建步骤、产物命名、签名/公证策略。
- 不引入 PAT / GitHub App / ruleset bypass（继续使用 `GITHUB_TOKEN` + `workflow_dispatch` 例外）。

## Decisions

### D1：根 `scripts/release-components.mjs` 作为唯一注册表与解析模块，纯 JS 不依赖第三方包

导出：

- `RELEASE_COMPONENTS`：当前仅 `ui` → `{ packageJson: 'packages/ui/package.json', buildInfo: 'packages/ui/src/common/build-info.json' }`；
- `isReleaseVersion` / `compareVersions` / `computeNextVersion` / `buildBumpedArtifacts`（用严格 `x.y.z` 的纯数字比较/递增实现，去掉对 `semver` 包的依赖）；
- `parseReleaseBranchName(branchName)`：正则 `^releasing/([a-z0-9]+(?:-[a-z0-9]+)*)-v(\d+\.\d+\.\d+)$`，返回 `{ component, version } | null`；
- `releaseBranchName(component, version)` / `releaseTagName(component, version)`：校验注册表与版本后返回 `releasing/<component>-v<version>` / `<component>-v<version>`；
- `getReleaseComponent(name)`：精确查表（支持 `lib-a-b-c` 这类含连字符 key），未注册抛错；
- `classifyReleaseBranch({ branchName, repoRoot })`：解析 + 查注册表 + 读取版本源，返回 `{ component, version, tag, state: 'needs-bump' | 'bumped', packageJson, buildInfo, currentVersion }`；版本回退/非法/未注册直接抛错；
- `bumpComponentVersion({ component, version, repoRoot, headHash, now })`：只写注册项声明的 `package.json` 与（若存在）`build-info.json`，返回 `{ previousVersion, version, files }`。

理由：`validate` job 要在不跑 `pnpm i` 的前提下执行，模块不能依赖 `semver` 等 node_modules；纯函数便于单测，且本地命令 / workflow CLI / build 脚本共用一份规则，避免分支名与版本比较逻辑分叉。

`packages/ui/scripts/steps/increase-package-version.mjs` 保留为薄封装（`build-nsis-installer.ps1 -BumpVersion` 仍在用）：re-export 上述纯函数，默认导出改为调用 `bumpComponentVersion({ component: options.component ?? 'ui', ... })`。

### D2：分支语法与解析

统一正则 `^releasing/([a-z0-9]+(?:-[a-z0-9]+)*)-v(\d+\.\d+\.\d+)$`，结尾锚定 + `-v` 分隔符，回溯停在最后一个能接上 `<X.Y.Z>` 的 `-v`：

- `releasing/ui-v0.19.0` → `ui` / `0.19.0`
- `releasing/lib-a-b-c-v1.2.3` → `lib-a-b-c` / `1.2.3`
- 解析成功仍必须 `getReleaseComponent(component)` 精确命中注册表，否则拒绝（防止 `releasing/foo-v1.0.0` 或拼错组件触发流水线）。

本地命令与 `release-ci` 使用同一个 `parseReleaseBranchName` 语义（workflow 通过 `node scripts/release-ci.mjs validate` 调用）。tag 规则 `<component>-v<X.Y.Z>` 对 `ui` 保持 `ui-v...` 兼容。

### D3：本地发布命令精简为「只准备分支并推送」

`prepareRelease({ component = 'ui', target, ... })`：

1. 校验 `component` 已注册、当前在干净 `dev`、`fetch origin --tags`、`git merge --ff-only origin/dev`；
2. 只读读取本地 dev 与该组件 `origin/master:<packageJson>` 的版本，取较新者为基准，`computeNextVersion` 计算目标版本；检查本地/远端 `releasing/<component>-v<ver>` 分支与 `<component>-v<ver>` tag 均不存在；
3. `git switch -c releasing/<component>-v<ver>`，`git merge --no-edit origin/master`（已最新跳过；失败时 `merge --abort` + `reset --hard` + 回 dev + 删除分支并报错）；
4. 合入后再读一次版本确认计算结果一致（不一致则清理并报错）；
5. 直接 `git push -u origin releasing/<component>-v<ver>`。

删除本地的 `bumpVersion` 调用、暂存校验与 `git commit`。CLI `release-new-version.mjs` 支持 `--component <name>` / `--component=<name>`（默认 `ui`），其余参数（`patch|minor|major|X.Y.Z` 或交互选择）不变。`pnpm --filter geekgeekrun-ui release` 入口保留。

### D4：远端 bump 与第二轮触发

`release-ci.yml`：

- 触发：`on.push.branches: ['releasing/*']` + `workflow_dispatch:`（无 input；内部用于第二轮）。concurrency `group: release`（全局串行所有组件），`cancel-in-progress: false`。
- `validate`（`contents: read`）：加 `actions/setup-node@v4`（20.16.0）与 `fetch-depth: 0`；先 `git fetch origin master --no-tags` + `git merge-base --is-ancestor origin/master HEAD`，再执行 `node scripts/release-ci.mjs validate >> "$GITHUB_OUTPUT"`，输出 `component` / `version` / `tag` / `state` / `package_json` / `build_info`。
- `bump`（`needs: validate`，权限 `contents: write` + `actions: write`；job 本身总是运行，内部按 `state` 决定步骤）：
  - `state == 'needs-bump'` 时：检查 `git ls-remote --tags origin refs/tags/<tag>` 为空（否则失败）；运行 `node scripts/release-ci.mjs bump <component> <version>` 写文件；`git add` 仅注册项的两个文件并校验暂存清单；`git commit -m "chore(release): <tag>"`；`git push origin HEAD:refs/heads/${GITHUB_REF_NAME}`；`gh workflow run release-ci.yml --repo "$GITHUB_REPOSITORY" --ref "$GITHUB_REF_NAME"`（`GH_TOKEN: ${{ github.token }}`）。
  - `state == 'bumped'` 时：只打印已升级，不写文件/不推/不 dispatch。
- 下游 `test` / `verify` / `build_*` / `publish`：`needs` 接上 `bump` 并在 job 级 `if: needs.validate.outputs.state == 'bumped'`（`test`、`verify` 显式加；构建依赖 verify，publish 依赖全部）。第一轮 bump run 中它们被跳过；第二轮 `workflow_dispatch` run 中 `github.sha` 即远端 bump 提交，`verify` 检查正确挂在该提交上。
- `publish` 从 validate outputs 读取 `COMPONENT` / `VERSION` / `TAG`，tag 用 `<tag>`、删除分支改用 `releasing/${COMPONENT}-v${VERSION}`。

理由：check run 只能挂在触发 run 的 commit 上，同 run 内创建 bump 提交无法让 `verify` 挂到新提交；`GITHUB_TOKEN` 推送不触发 push workflow，但 `workflow_dispatch` 例外会创建新 run，且不需要 PAT/App。bump run 轻量，dispatch 出来的 run 在并发组排队，等 bump run 结束即执行。

### D5：CLI 拆分

根新增 `scripts/release-ci.mjs`：

- `validate`：读 `GITHUB_REF_NAME`，调 `classifyReleaseBranch`，把结果以 `key=value` 写到 stdout（workflow 重定向到 `$GITHUB_OUTPUT`）；错误输出 `::error::...` 并 `exit 1`。
- `bump <component> <version>`：调用 `bumpComponentVersion`（`headHash` 用 `git rev-parse HEAD`，`now` 默认 `Date.now()`）。
- 作为可导入模块导出 `runValidate` / `runBump` 供单测，仅在被直接执行时解析 `process.argv`。

### D6：单测与验证

- 新增 `scripts/release-components.test.mjs`：版本比较/递增、分支解析表（`ui`、`lib-a-b-c`、`lib-v`、非法版本）、tag/branch 生成、未注册组件拒绝、`classifyReleaseBranch` 三态（needs-bump / bumped / 回退失败）、`bumpComponentVersion` 在临时目录写两个文件并校验 `buildVersion`/`buildHash`/仅修改目标文件。
- 更新 `packages/ui/scripts/steps/release-flow.test.mjs`：去掉本地 bump/commit 断言，断言只读、不 `git add`/`commit`、只推发布分支；保留冲突清理、不干净、版本已存在、未注册组件等场景。
- 更新 `packages/ui/scripts/steps/increase-package-version.test.mjs` 与 `vitest.config.ts`（node project 纳入根 `scripts/**/*.test.mjs`）。
- YAML 解析检查 `release-ci.yml` 的触发、job 依赖与权限。

### D7：迁移 / 引导（workflow_dispatch 的默认分支要求）

`workflow_dispatch` 只在 workflow 文件位于默认分支（`master`）时可用。当前 `master` 上的 `release-ci.yml` 为旧版本（只有 push 触发）。本变更合入 `dev` 后、首次使用远端 bump 发布前，必须让 `master` 上的 `release-ci.yml` 包含 `workflow_dispatch`（一次性把含本变更的 `release-ci.yml` 合入 master，例如随下一次人工合并或单独 PR）；否则 bump job 的 `gh workflow run` 会报 `workflow does not have workflow_dispatch trigger`。在完成该引导前，发布分支首次 push 的 bump run 会完成远端 bump 提交，但第二轮无法自动触发——此时可对 `releasing/*` 分支手动重新 push 或等待 master 更新后手动 `workflow_dispatch`。文档（CLAUDE.md）记录该前提。

## Risks / Trade-offs

- [`gh workflow run` dispatch 失败时 bump 提交已推送到分支] → 分支处于 `bumped` 状态，重跑原始 run 会用旧 SHA 重新计算 needs-bump 并因非快进推送失败；恢复办法：对发布分支手动 `workflow_dispatch`（或删除分支重新发布）。bump job 在 dispatch 前不做不可逆的 master/tag 操作，`master`/tag/Release 不受影响。
- [一次发布两次 run，增加少量排队/额度开销] → bump run 只有轻量 job；并发组全局串行，代价可接受。
- [首次启用前 master 缺 `workflow_dispatch`] → 见 D7 引导步骤与文档。
- [多组件后续扩展时共享 `release-ci.yml` 的构建 job 仍为 UI 专用] → 本次只注册 `ui`；将来组件需按注册表增加对应构建 job/工作流，并在更新器过滤 `ui-v` 前缀（非本次范围）。
- [远端 bump 提交由 `github-actions[bot]` 创建且未签名] → ruleset 未开启 Require signed commits，不影响；如将来开启需另行配置签名。
- [校验脚本不安装依赖直接用 node] → `scripts/release-components.mjs` 避免第三方 import（含去掉 `semver`），validate job 仅需 setup-node + git。

## Migration Plan

1. 先完成 0.18.1（旧流程）发布或确认其运行状态；本变更从 `dev` 切新分支实现。
2. 实现 + devbox 验证通过后合入 `dev`。
3. 一次性把含本变更的 `.github/workflows/release-ci.yml` 推上 `master`（满足 `workflow_dispatch` 默认分支前提）。
4. 下次发布执行 `pnpm --filter geekgeekrun-ui release -- patch`（或 `-- --component ui minor` 等），观察 bump run 完成远端提交并自动触发第二轮 run，后续测试/构建/publish 与旧流程一致。
5. 回滚：恢复到上一版 `release-ci.yml` 与本地 bump 脚本提交即可退回「本地升版本」流程；已发布 tag/Release 不受影响。
