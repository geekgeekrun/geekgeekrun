## Context

见 `proposal.md` 的 Why。当前 `.github/workflows/release-ci.yml` 同时监听 `push`（`releasing/*`）与 `workflow_dispatch`，通过 `validate` 输出的 `state`（`needs-bump` / `bumped`）做 job 级门控：push 轮次只有 `validate` + `bump` 真正执行，其余 job 显示 skipped；dispatch 轮次 `bump` 只走空 step。`scripts/release-ci.mjs` 已提供 `validate`（输出 component/version/tag/state/package_json/build_info）与 `bump <component> <version>`，任务只需重排 workflow。

`workflow_dispatch` 依赖 workflow 文件位于默认分支 `master`：新 `release-publish.yml` 同样需要在 `master` 上才能被 `gh workflow run release-publish.yml` 触发。

## Goals / Non-Goals

**Goals:**

- 两个阶段各自有清晰的工作流名称与 run 标题，运行记录中不再出现「一堆 skipped」的轮次。
- 按阶段最小化权限：Release Bump 只做校验/升版本/触发（`contents: write` + `actions: write`）；Release Publish 顶层只读，仅 `publish` job 写仓库。
- 保持原有语义：同一发布分支、同一 bump 提交、`verify` 仍由 publish run 挂在 bump 提交上、并发组继续全局串行。

**Non-Goals:**

- 不改变版本注册表、分支名语法、本地发布命令、构建步骤与产物命名。
- 不引入 PAT / GitHub App / ruleset bypass；继续使用 `GITHUB_TOKEN` 与 `workflow_dispatch` 例外。
- 不处理 `release-bump.yml` 内部按 state 条件跳过的 step（正常 push 流程下 state=needs-bump，不会走到跳过分支；只有手动预先 bump 再推分支时才会跳过变更步骤，但仍会触发 Release Publish）。

## Decisions

### D1：两个独立 workflow 文件 + 明确的显示名与 run-name

| 文件 | `name:` | `run-name:` | 触发 |
|---|---|---|---|
| `.github/workflows/release-bump.yml` | `Release Bump` | `Bump ${{ github.ref_name }}` | `push.branches: ['releasing/*']` |
| `.github/workflows/release-publish.yml` | `Release Publish` | `Publish ${{ github.ref_name }}` | `workflow_dispatch` |

两者都保留 `concurrency: { group: release, cancel-in-progress: false }`（GitHub concurrency group 在仓库内跨 workflow 生效，Bump run 结束前 Publish run 会排队等待，不会并发推 master）。

理由：同一 workflow 无法在不同触发下展示不同 `name`，`run-name` 只能改标题、不能去掉 skipped job；拆文件才能让每个 run 只包含自身阶段的 job 与权限。名字不绑定 `ui`，未来 `cli`/`core`/`lib` 组件共用同一套发布流程。

### D2：`release-bump.yml` 单 job 完成整条准备链路

仅一个 job `bump`（`runs-on: ubuntu-22.04`，`permissions: { contents: write, actions: write }`），步骤：

1. checkout（`fetch-depth: 0`）+ setup-node 20.16.0；
2. `git fetch origin master --no-tags` 并检查 `origin/master` 是 HEAD 祖先，否则失败（提前失败，不进入 bump）；
3. `node scripts/release-ci.mjs validate > release-meta.env`，`cat` 到日志并追加到 `$GITHUB_OUTPUT`；step `id: meta` 输出 `component`/`version`/`tag`/`state`/`package_json`/`build_info`；
4. `if state == 'needs-bump'`：
   - 检查远端 tag `<tag>` 不存在（存在则失败，不做任何修改）；
   - `node scripts/release-ci.mjs bump "$COMPONENT" "$VERSION"` 写该组件版本文件；
   - 只 `git add` 版本文件、校验暂存清单、提交 `chore(release): <tag>`、`git push origin HEAD:refs/heads/${GITHUB_REF_NAME}`（`GITHUB_TOKEN` 推送不会再次触发 push workflow）；
5. 无论 `state` 是 `needs-bump` 还是 `bumped`，最后一步都执行 `gh workflow run release-publish.yml --repo "$GITHUB_REPOSITORY" --ref "$GITHUB_REF_NAME"`（`GH_TOKEN: ${{ github.token }}`），触发 Release Publish。

理由：与原来 `validate` + `bump` 两个 job 相比合并成一个 job，省去 job 间 outputs 装配，也没有别的 job 需要 skipped；失败点集中、权限范围明确。若分支在推送前已被手动升好版本（state=`bumped`），bump 步骤按 `if` 跳过，仍会触发 Release Publish。

### D3：`release-publish.yml` 只接受 `workflow_dispatch`，validate 强制 `state=bumped`

顶层 `permissions: contents: read`，job 图：`validate → test (matrix) → verify → build_windows/build_macos/build_linux → publish`，不再有 `bump` job 与 `if: state == 'bumped'` 门控：

- `validate`：checkout `fetch-depth: 0` + setup-node；`git fetch origin master --no-tags` 检查 `origin/master` 是 HEAD 祖先；运行 `node scripts/release-ci.mjs validate > release-meta.env` 并读取 `state`；若 `state != 'bumped'` 直接失败并提示「请推送到发布分支由 Release Bump 升版本后触发」；把 `component/version/tag/state/package_json/build_info` 写入 `$GITHUB_OUTPUT`。
- `test`（四个矩阵组合）、`verify`（非矩阵，名字精确为 `verify`）、四平台构建与 `publish` 的步骤、权限、变量名沿用原 `release-ci.yml` 的实现（`publish` 使用 `COMPONENT`/`VERSION`/`TAG`，删除 `releasing/${COMPONENT}-v${VERSION}`）。

`workflow_dispatch` 在发布分支 ref 上触发时 `github.sha` 就是 Release Bump 推回的 bump 提交，因此 `verify` 检查正确挂在该提交上，满足 master 规则集的必填状态检查。

### D4：迁移与引导

`release-publish.yml` 需要存在于默认分支 `master` 才能被 `gh workflow run` 触发。合入 `dev` 后、首次发布前，必须把包含本变更的 `release-bump.yml` 与 `release-publish.yml` 放到 `master`（一次合并即可；旧 `release-ci.yml` 可同时移除）。在完成引导前：推 `releasing/*` 会触发 Release Bump 并完成远端 bump 提交，但 dispatch 步骤会因 `master` 上缺少可 dispatch 的 `release-publish.yml` 而失败，此时发布分支处于 `bumped` 状态，待 `master` 更新后对发布分支手动 `workflow_dispatch` Release Publish 即可续完。

## Risks / Trade-offs

- [两个 workflow 文件都需要在 master 上，引导步骤比单文件多一个文件] → 文档与 `CLAUDE.md` 写明一次合并即可；`release-publish.yml` 未上 master 前 dispatch 失败的恢复路径见 D4。
- [Release Bump run 与 Release Publish run 是两个 Actions 记录，需要跨记录查看完整发布链路] → 两个名称与 `run-name` 明确标出阶段和分支名；publish run 的触发者显示为 `github-actions[bot]`。
- [Release Bump 的 `state=bumped` 分支仍保留 `if` 跳过 step，在手动预 bump 推送的罕见场景下个别 step 显示 skipped] → 正常发布路径不会出现；可接受。
- [权限/行为回归] → 除移除 `bump` job 与门控外，所有测试、构建、发布脚本原样搬迁；YAML 解析检查两个文件的触发/job 依赖/权限，devbox 跑既有校验。

## Migration Plan

1. 从 `dev` 切分支实现两个 workflow、删除 `release-ci.yml`、更新规范与 `CLAUDE.md`；`openspec validate` 与现有测试通过。
2. 合入 `dev` 后，把含两个新 workflow 的提交合入 `master`（一次性；移除旧 `release-ci.yml`）。
3. 执行 `pnpm --filter geekgeekrun-ui release -- patch`：Release Bump run 完成远端 bump 并触发 Release Publish run，后者完成测试/构建/发布。
4. 回滚：恢复原 `release-ci.yml` 提交即可回到单 workflow 两轮模式；已发布 tag/Release 不受影响。
