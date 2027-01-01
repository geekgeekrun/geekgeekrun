## Context

见 `proposal.md` 的 Why。当前相关事实：

- `.github/workflows/release-ui.yml` 由 `ui-v*` tag 触发，四个 job（`build_on_windows` / `build_on_macos` 矩阵 / `build_on_linux` / `release`）已经验证可用，新流程沿用其构建步骤与产物命名；它与 `ncipollo/release-action`、`prerelease: true`、占位 body 一起废弃。
- `.github/workflows/ci.yml` 的 push 触发在分支 `ci/restrict-push-triggers`（`664b43ad`）上已限制为 `master` / `dev`，本变更以此为前提，`releasing/*` 天然不触发 `ci.yml`。
- App 内更新器（`packages/ui/src/main/features/updater.ts`）只认非 draft、非 prerelease 的 release，tag 需匹配 `ui-v<semver>`，`body` 作为更新说明展示；产物按 `.exe` / `.dmg` / `.deb` 与 `_<arch>` 消歧。
- 仓库 `master` 的 ruleset 采用「方案 A」：只开 `Require status checks to pass`（必填 `verify`）、`Restrict deletions`、`Block force pushes`；不开 PR 规则，bypass list 留空（该仓库 bypass 选不到 GitHub Actions actor）。
- 本地发版脚本 `packages/ui/scripts/release-new-version.mjs` 目前只 bump 版本、把提交留在本地并只推 tag。

## Goals / Non-Goals

**Goals:**

- 发布只能从 `releasing/ui-vX.Y.Z` 分支发起，且测试/构建全绿才会合入 `master` 并发布。
- 发布提交即被打 tag 的提交，也是快进到 `master` 的同一 SHA，构建产物与 tag 严格对应。
- 发布流水线可重跑：部分成功后重跑能续完，不重复制造状态，失败不删发布分支。
- 本地发布命令只做「建分支 + 合 master + 升版本 + 推分支」，不做合并发布，放权给 CI。

**Non-Goals:**

- 不做代码签名 / macOS notarization。
- 不改 App 更新器逻辑与产物命名规则。
- 不引入 PR 自动合并、GitHub App/PAT 或 environment 审批。
- 不修复现有构建链路里的外部下载（Chocolatey NSIS、NSIS prebuilt bundle）校验问题。
- 不处理 `dev` 在发布后的自动回同步（下一次发布合 master 会带回版本提交；如需自动同步另开变更）。

## Decisions

### D1：以 `releasing/ui-vX.Y.Z` 分支推送替代 tag 推送作为唯一发布入口

推送分支触发 `release-ci`，全部通过后 workflow 才在发布提交上创建 tag `ui-vX.Y.Z` 与 Release。移除 `release-ui.yml` 的 tag 触发。

- 理由：tag 一旦推送就代表「已发布」，无法在打 tag 前串起测试与构建门禁；分支是天然的「候选发布」ref，失败可以直接重跑或删掉，不留下错误 tag。
- 备选：保留 tag 触发并在 `release-ui.yml` 里补测试 job——同样可行，但 tag 与版本不匹配时清理麻烦，且老 workflow 与新流程双入口易混。
- 备选：`workflow_dispatch` 手动触发——无法把「版本 → 分支名 → 提交内容」绑定起来，审计性差。

### D2：本地命令拆成「纯逻辑模块 + 可注入 git runner」

把发布命令的实现放到 `packages/ui/scripts/steps/release-flow.mjs`：导出纯函数（解析目标版本、校验 semver/严格 `X.Y.Z`、生成下一个版本、校验分支名等）与一个接受注入 `git` runner / `bumpVersion` / `log` 的编排函数；`release-new-version.mjs` 只做 CLI 参数解析（`patch|minor|major|X.Y.Z`，缺省用 `@inquirer/prompts` 交互选择）并调用编排函数。`increase-package-version.mjs` 扩展为支持「精确设置版本」与「按类型递增」两种入口，仍只写 `package.json` 与 `build-info.json`。

- 理由：git 操作与冲突中止/清理分支的分支路径可以在单测里用假的 runner 完整覆盖，不需要真实仓库；CLI 保持薄。
- 备选：像旧脚本一样 `execSync` 字符串拼接——无法单测且易受路径/空格影响；改用 `execFileSync('git', args)` 参数数组。

流程细节：

- 开工前校验：当前分支必须是 `dev`；`git status --porcelain` 为空；`git fetch origin` 后用 `git merge --ff-only origin/dev` 把本地 `dev` 快进到最新（失败说明分叉/有额外提交，报错退出）；检查本地与远端均无 `releasing/ui-v<target>` 分支、无 `ui-v<target>` tag。
- 创建 `releasing/ui-v<target>` 后执行 `git merge --no-edit origin/master`：返回「Already up to date」视为已最新并直接继续；成功则保留 merge（或快进）；非零退出视为冲突 → `git merge --abort`、`git checkout dev`、`git branch -D releasing/ui-v<target>`、报错退出。
- 版本计算在合入 master **之后**进行：从合入后的 `packages/ui/package.json` 读当前版本再应用目标（这样能从 master 上带回的上一次版本提交继续递增）。版本号只允许严格 `X.Y.Z`，不允许 prerelease 后缀（NSIS 与更新器的共同约束）。
- 升版本提交只 `git add` 两个文件（`packages/ui/package.json`、`packages/ui/src/common/build-info.json`），提交信息 `chore(release): ui-v<X.Y.Z>`；`buildHash` 沿用现状取提交前 HEAD（自身 SHA 无法写入自身）。
- 最后 `git push -u origin releasing/ui-v<X.Y.Z>`。脚本不推 `master`、不建 tag/release，也不删除远端发布分支。

### D3：`release-ci` 的 job 图与 `verify` 检查

`on.push.branches: ['releasing/ui-v*']`，`concurrency: { group: ui-release, cancel-in-progress: false }`，顶层 `permissions: contents: read`。Job 依赖链：

```
validate → test (matrix: windows-2022 / ubuntu-22.04 / macos-15-intel / macos-15)
         → verify  (非矩阵汇总 job，名字精确为 verify，needs: [test])
         → build_windows / build_macos (intel+arm64 矩阵) / build_linux  (needs: [verify])
         → publish (needs: [verify, build_windows, build_macos, build_linux]，permissions: contents: write)
```

- `validate`：checkout `fetch-depth: 0`；校验 `GITHUB_REF_NAME` 正则与 `packages/ui/package.json` 版本相等；并提前检查 `git merge-base --is-ancestor origin/master HEAD`（早失败，不让测试/构建白跑）。注意这里只「检查」不修改，真正的竞态检查在 publish 再做一次。
- `test` 矩阵：每个平台都跑 `verify:modules`、`verify:worker-clean`、`verify:typecheck-ratchet`，ubuntu 跑 `test:coverage`（覆盖率门槛只在 ubuntu 判），其余平台跑 `test:unit`。沿用 `ci.yml` 的 Node 20.16.0 / pnpm 8.15.9 / `pnpm i --force` / 跳过浏览器下载；Windows 保留旧的 `Patch pnpm` 步骤。
- `verify`：不跑真实步骤（只汇总 `needs: [test]`），job 名精确为 `verify`——`master` 规则集要求的检查名就是这个。矩阵 job 的检查名带后缀（`test (ubuntu-22.04)`），不会被误当成必填项。
- 构建 job 直接搬 `release-ui.yml` 现有步骤与产物名（`geekgeekrun-ui_<version>_x64_setup.exe`、`geekgeekrun-ui_<version>_{x64,arm64}.dmg`、`geekgeekrun-ui_<version>_x64.deb`），仅注入 `VITE_APP_GTAG_*` secrets 并保持只读权限。

- 理由：`verify` 非矩阵是规则集方案 A 能放行 `GITHUB_TOKEN` 推送的关键——状态检查按 commit SHA 关联，发布分支同一 SHA 上有通过的 `verify`，fast-forward 到 `master` 即满足规则。
- 备选：直接让规则集必填 `test (ubuntu-22.04)` 等矩阵名——矩阵展开依赖 runner 标签，名字易漂移；且以后加平台要改规则集。

### D4：publish 的顺序、竞态与幂等

publish 单独一个 job，checkout `fetch-depth: 0` 并配置 git 身份（`github-actions[bot]`），`GH_TOKEN: ${{ github.token }}`：

1. **快进前置校验**：`git fetch origin master --tags`；确认 `git merge-base --is-ancestor origin/master HEAD`。不成立立即失败并提示「master 已前进，请重新执行发布」；**不**把新 master 合进发布分支再推（那会让已构建产物与树不一致）。
2. **tag 校验**：`git ls-remote --tags origin refs/tags/ui-v<X.Y.Z>`。已存在且指向 `HEAD` → 之后复用；已存在但指向别的提交 → 立即失败（连 master 都不动）；不存在 → 留到快进 master 后创建。
3. **快进 master**：若 `origin/master` 已等于 `HEAD` 跳过；否则 `git push origin HEAD:refs/heads/master`（非 force）。
4. **创建 tag**：不存在时 `git tag ui-v<X.Y.Z> HEAD` 且 `git push origin refs/tags/ui-v<X.Y.Z>`；已存在且指向发布提交时复用。
5. **下载产物**（`actions/download-artifact@v4`，`pattern: binary-geekgeekrun-ui-*`，`merge-multiple: true`）。
6. **发布 Release**：`gh release view ui-v<X.Y.Z>` 不存在 → `gh release create ui-v<X.Y.Z> --target <HEAD> --title ui-v<X.Y.Z> --generate-notes <产物...>`；已存在 → `gh release upload ui-v<X.Y.Z> <产物...> --clobber`，并确保 `--prerelease=false --draft=false`（`gh release edit`）。发布类型为正式（非 prerelease），发布说明由 `--generate-notes` 生成，使 App 更新器可见。
7. **删除发布分支**：最后一步 `git push origin --delete releasing/ui-v<X.Y.Z>`。

- 顺序选择的理由：先确认 master 未前进再动任何 ref；tag 只做校验不先创建，可以在 tag 冲突时尽早失败、连 master 都不动；master 快进后再创建 tag；产物/Release 最后，失败时发布分支还在，重跑可按上述分支幂等续完。
- 备选：用 `ncipollo/release-action`——旧 workflow 用的就是它，但它把创建 tag/Release/附件揉在一起，幂等与 tag 指向校验不好做；改用 `gh` CLI + `git` 显式控制。
- 注意：`GITHUB_TOKEN` 推 `master` 不会触发 `ci.yml`（GitHub 对 token 触发的推送抑制下游 workflow），测试已经在 `release-ci` 里跑过 `verify`，无需重复；若将来换成 PAT/App token 才会触发。
- 删除发布分支用 `GITHUB_TOKEN`，`releasing/*` 不在 master ruleset 匹配范围，不受规则影响。

### D5：本变更依赖的 `master` 规则集（人工配置，写入文档）

`Require status checks to pass`（必填 `verify`）+ `Restrict deletions` + `Block force pushes`；其余规则（PR、linear history、merge queue、signed commits、restrictions）关闭；bypass list 留空。工作流本身的 `permissions` 与 git 身份配置要保证 `GITHUB_TOKEN` 有 `contents: write` 以推 master/tag 与创建 Release。

### D6：删除旧入口与脚本

- 删除 `.github/workflows/release-ui.yml`（其 `ui-v*` tag 触发与本流程冲突，且 window/mac/linux 构建步骤迁入 `release-ci.yml`）。
- `packages/ui/scripts/steps/release-version.mjs` 改为只做仓库内提交/打印指引的薄封装或直接删除（其 `git add -A` + `git push tag` 行为被完全替换）；保留文件与否以任务清单为准，原则是仓库里不再存在「推 tag 触发发布」或 `git add -A` 的路径。
- 更新 `CLAUDE.md` 的发布说明（改为 `releasing/ui-vX.Y.Z` 分支触发 `release-ci` 与上述命令）。

## Risks / Trade-offs

- [master 规则集未按 D5 配置（尤其开了 PR 规则或 Required status checks 必填项名字不对）] → publish 推送被拒。Mitigation：文档明确配置步骤；首次发布前人工核对；ruleset 必填检查名必须是精确的 `verify`。
- [四个平台的单测从未在 CI 跑过（此前只跑 ubuntu），Windows/macOS 可能出现平台相关失败] → 发布被正确阻塞但首次发布体验差。Mitigation：实现后在本地/临时分支先拿一个 `releasing/*` 试跑；若确有平台性问题修复测试或调整平台矩阵，不跳过门禁。
- [构建期间有人把新提交合入 master] → publish 按 D4 直接失败，需要重新发布。Mitigation：发布窗口内避免合入 master；concurrency 已串行化发布本身。
- [任何有写权限的人都能推 `releasing/*` 触发自动发布] → 与旧的「能推 `ui-v*` tag」同等信任级别。Mitigation：必要时后续用 ruleset 限制 `releasing/*` 创建者或加 environment 审批（非本次范围）。
- [macOS 未签名未公证、Windows 未签名] → 用户安装仍有安全提示。Non-goal，保持现状。
- [Windows job 仍从 Chocolatey 拉 NSIS、从另一个仓库拉 prebuilt bundle，无校验] → 供应链与可用性风险未变。Non-goal，构建步骤原样迁移。
- [`--generate-notes` 生成的发布说明可能为空或噪声] → 不阻塞发布，可在 Release 页面人工编辑；App 更新器读取 `body`。

## Migration Plan

1. 先合并前提改动：`ci.yml` 的 push 触发限制（分支 `ci/restrict-push-triggers`，`664b43ad`），确保 `releasing/*` 不会触发 `ci.yml`。
2. 本分支（`feature/branch-driven-release`）实现 `release-ci.yml`、重写本地脚本与测试、删除 `release-ui.yml`、更新 `CLAUDE.md`；`openspec validate` 与全量单测通过。
3. 人工按 D5 配置 `master` ruleset，并确认仓库 Actions 权限允许 workflow 以 `contents: write` 运行。
4. 首次发布用 `pnpm --filter geekgeekrun-ui release` 走完整流程验证；若 publish 阶段失败，修复后重跑 workflow。
5. 回滚：恢复 `release-ui.yml` 与旧脚本提交即可退回 tag 触发模式；已发布的 tag/Release 不受影响。
