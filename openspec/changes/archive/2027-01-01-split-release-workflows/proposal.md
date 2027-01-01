## Why

当前 `releasing/*` 发布被拆成同一 `Release CI` 工作流的两轮 run：第一轮 push 只跑 `validate` + `bump`，`test` / `verify` / `build_*` / `publish` 全部显示为 skipped；第二轮 `workflow_dispatch` 才跑完整流程。两轮同名、侧边栏看不出区别，skipped 的 job 列表对不熟悉设计的人容易造成误解（像是配错或漏跑），也不利于按阶段收紧权限与阅读运行记录。

## What Changes

- 将原 `.github/workflows/release-ci.yml` 拆分为两个独立 workflow：
  - `release-bump.yml`（显示名 **Release Bump**，run 名 `Bump releasing/...`）：仍由推送 `releasing/*` 分支触发，单 job 完成校验、按需远端升版本/提交/推回发布分支，并触发下一阶段；权限为 `contents: write` + `actions: write`。
  - `release-publish.yml`（显示名 **Release Publish**，run 名 `Publish releasing/...`）：只由 `workflow_dispatch` 触发（由 Release Bump 调用）；`validate` 要求 state=`bumped` → 四平台测试 → 汇总 `verify` 检查 → 四平台构建 → `publish`（快进 master、打 tag、发正式 Release、删发布分支）；顶层只读，仅 publish job 有 `contents: write`。
- 删除 `.github/workflows/release-ci.yml`；两个 workflow 共享 `concurrency: group: release` 与 `scripts/release-ci.mjs` 校验/升级逻辑。
- 更新 `ui-release` 规范（工作流名称、触发关系、权限、`verify` 归属）与 `CLAUDE.md` 发布说明；迁移前提更新为两个新 workflow 文件需位于默认分支 `master`（尤其 `release-publish.yml` 才能被 `workflow_dispatch` 触发）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui-release`: 发布流程拆为 Release Bump（push `releasing/*`，远端升版本并触发下一阶段）与 Release Publish（仅 `workflow_dispatch`，校验 state=`bumped` 后测试、构建、发布），消除同工作流中的 skipped job 轮次。

## Impact

- 删除 `.github/workflows/release-ci.yml`；新增 `.github/workflows/release-bump.yml`、`.github/workflows/release-publish.yml`。
- 更新 `CLAUDE.md` 的发布说明与 `scripts/release-ci.mjs` 中指向旧工作流的注释。
- 不修改 `scripts/release-components.mjs` 的注册表/解析/升级逻辑与本地 `release` 命令行为。
- 不改变 `master` 规则集要求（仍为必填 `verify`、`Restrict deletions`、`Block force pushes`，无 bypass）。
