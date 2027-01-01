# ui-release Specification

## Purpose
定义 geekgeekrun UI 的发布流程：由 `releasing/ui-v<X.Y.Z>` 发布分支触发的 `release-ci` 流水线完成四平台测试与构建，全部通过后自动把发布提交快进到 `master`、打 `ui-v<X.Y.Z>` tag 并发布正式 GitHub Release。

## Requirements

### Requirement: 发布分支命名与触发隔离

UI 发布的唯一入口是名为 `releasing/ui-v<X.Y.Z>` 的发布分支（`X`、`Y`、`Z` 为非负整数）。向该分支推送 MUST 触发 `release-ci` 工作流；日常 CI（`ci.yml`）的 push 触发范围 MUST 只包含 `master` 与 `dev`，因此推送 `releasing/*` 分支 MUST NOT 触发 `ci.yml`。旧的 `ui-v*` tag 推送 MUST NOT 再触发任何构建/发布工作流。

`release-ci` MUST 在测试与构建之前校验：分支名严格匹配 `^releasing/ui-v(\d+)\.(\d+)\.(\d+)$`，且 `packages/ui/package.json` 的 `version` 与之完全相等。不满足任一条件时 MUST 立即失败，不得进入测试、构建或发布。

#### Scenario: 合法发布分支触发 release-ci

- **WHEN** 用户把提交 `chore(release): ui-v0.19.0` 推送到 `releasing/ui-v0.19.0`，且该提交上 `packages/ui/package.json` 的版本为 `0.19.0`
- **THEN** 仅 `release-ci` 被触发，`ci.yml` 不被触发
- **AND** `release-ci` 的校验步骤通过并继续执行测试矩阵

#### Scenario: 非法发布分支名被拒绝

- **WHEN** 向 `releasing/ui-vtest` 或 `releasing/ui-v0.19` 推送
- **THEN** `release-ci` 在测试与构建之前失败并给出分支名校验错误

#### Scenario: 分支名与 package.json 版本不一致

- **WHEN** 推送 `releasing/ui-v0.19.0` 但该提交上 `packages/ui/package.json` 的版本是 `0.18.1`
- **THEN** `release-ci` 在测试与构建之前失败并提示版本不一致

#### Scenario: 推送版本 tag 不再触发旧发布流程

- **WHEN** 推送 `ui-v0.19.0` tag
- **THEN** 不触发任何发布构建工作流

### Requirement: 本地发布命令准备发布分支

`packages/ui` 的 `release` 脚本（经 `pnpm --filter geekgeekrun-ui release` 调用）MUST 按以下顺序准备并推送发布分支：

1. 要求当前分支为 `dev` 且工作区干净，否则报错退出且不创建任何分支/提交；
2. 获取远端最新状态，并保证本地 `dev` 包含最新 `origin/dev`（处于其后则快进，分叉则报错退出）；
3. 创建 `releasing/ui-v<X.Y.Z>` 分支；
4. 合入最新 `origin/master`：若已是最新则跳过合并；若无冲突则生成合并（或直接快进）；若发生冲突 MUST 中止合并、切回 `dev`、删除刚创建的发布分支并报错退出；
5. 在发布分支上升级版本号并形成**唯一一个**提交：只修改 `packages/ui/package.json` 的 `version` 与 `packages/ui/src/common/build-info.json`（`version`、`buildVersion`、`buildTime`、`buildHash` 同步更新），提交信息为 `chore(release): ui-v<X.Y.Z>`；
6. 推送 `releasing/ui-v<X.Y.Z>` 到 `origin` 以触发 `release-ci`。

目标版本 MAY 由命令行参数指定（`patch` / `minor` / `major` 或显式 `X.Y.Z`），未指定时 MUST 交互选择。目标版本 MUST 是严格三段数字且大于当前版本。若本地或远端已存在同名发布分支或 `ui-v<X.Y.Z>` tag，命令 MUST 在创建分支前失败。该命令 MUST NOT 直接推送 `master`，也 MUST NOT 创建 tag 或 GitHub Release。

#### Scenario: 从最新 dev 成功准备并推送发布分支

- **WHEN** 当前在干净的 `dev` 分支、本地与 `origin/dev` 一致、`origin/master` 已包含于 `dev`，用户选择 `minor` 发布且当前版本为 `0.18.0`
- **THEN** 命令创建 `releasing/ui-v0.19.0`，跳过 merge（已最新），提交一次版本升级，并推送该分支
- **AND** 本地 `dev` 与 `master` 不被修改

#### Scenario: 合入 master 产生冲突时中止并清理

- **WHEN** `origin/master` 与 `dev` 在发布分支上合并产生冲突
- **THEN** 命令执行 `git merge --abort`、切回 `dev`、删除 `releasing/ui-v<X.Y.Z>` 分支并以非零状态退出
- **AND** 不产生任何提交，也不推送任何 ref

#### Scenario: 工作区不干净或当前不在 dev

- **WHEN** 当前分支不是 `dev`，或工作区存在未提交改动
- **THEN** 命令报错退出，不创建分支、不提交、不推送

#### Scenario: 目标版本非法或已存在

- **WHEN** 指定的目标版本不是 `X.Y.Z`、不大于当前版本，或 `ui-v<X.Y.Z>` tag / `releasing/ui-v<X.Y.Z>` 分支已存在
- **THEN** 命令报错退出且不创建分支

### Requirement: release-ci 测试门禁与 verify 状态检查

`release-ci` MUST 在三个平台、四种架构组合上并行执行静态校验与单元测试：`windows-2022`（x64）、`ubuntu-22.04`（x64）、`macos-15-intel`（x64）、`macos-15`（arm64）。每个组合 MUST 运行 `verify:modules`、`verify:worker-clean`、`verify:typecheck-ratchet` 与单元测试；覆盖率门槛（`test:coverage`）MUST 至少在 ubuntu 组合上判定。

所有测试组合通过后，工作流 MUST 产生一个名为 `verify` 的非矩阵汇总检查并使其在该发布提交上成功（供 `master` 规则集的必填状态检查识别）。任一静态校验或测试组合失败时 MUST NOT 进入构建与发布阶段。

#### Scenario: 四平台测试全部通过

- **WHEN** `releasing/ui-v0.19.0` 触发 `release-ci` 且四个测试组合全部通过
- **THEN** 发布提交上存在名为 `verify` 且结论为成功的检查
- **AND** 各平台构建任务随后开始

#### Scenario: 任一平台测试失败

- **WHEN** 四个测试组合中任意一个失败
- **THEN** `verify` 不成功，构建与 publish 任务不运行
- **AND** `master` 与 tag 不被修改，`releasing/ui-v0.19.0` 分支保留

### Requirement: 四平台产物构建

在 `verify` 通过后，`release-ci` MUST 构建并上传以下四个平台的产物，且构建任务 MUST 仅拥有只读仓库权限（`contents: read`）：

- Windows x64：经 NSIS Modern UI 打出的安装包 `geekgeekrun-ui_<version>_x64_setup.exe`；
- macOS x64：`geekgeekrun-ui_<version>_x64.dmg`；
- macOS arm64：`geekgeekrun-ui_<version>_arm64.dmg`；
- Linux x64：`geekgeekrun-ui_<version>_x64.deb`。

任一构建任务失败时 MUST NOT 执行 publish。

#### Scenario: 四个构建全部成功

- **WHEN** `verify` 成功且四个平台构建任务全部成功
- **THEN** 四个产物作为工作流产物上传，publish 任务开始执行

#### Scenario: 任一平台构建失败

- **WHEN** Windows 或任一 macOS / Linux 构建失败
- **THEN** publish 任务不运行，`master`、tag 与 Release 均不更新，发布分支保留

### Requirement: 自动快进 master、打 tag 并发布正式 Release

publish 任务 MUST 仅在 `verify` 与全部构建任务成功后运行，且 MUST 先确认 `origin/master` 仍是发布提交（发布分支 tip）的祖先：若不是（说明构建期间 `master` 已前进），MUST 失败并且 MUST NOT 把新 `master` 合并进发布分支后再推送，以失败提示重新发布。确认通过后 MUST 依次完成：

1. 以 `GITHUB_TOKEN` 将 `master` 快进到发布提交（`master` 已指向该提交时跳过）；
2. 在该提交上创建 tag `ui-v<X.Y.Z>`；
3. 创建**非 prerelease** 的 GitHub Release（tag 为 `ui-v<X.Y.Z>`，附自动生成的发布说明），上传全部平台产物；
4. 仅在以上全部成功后删除远端 `releasing/ui-v<X.Y.Z>` 分支。

publish 任务 MUST 具备幂等重跑能力：`master` 已指向发布提交时跳过推送；tag 已存在且指向发布提交时复用（指向其他提交则失败）；Release 已存在时复用并补传/覆盖产物。任何一步失败时 MUST NOT 删除发布分支，且不得产生部分新状态之外的额外修改；重跑工作流 MUST 能从失败处继续完成发布。

#### Scenario: 正常发布

- **WHEN** `verify` 与四平台构建成功、`origin/master` 是发布提交的祖先、`ui-v0.19.0` tag 与 Release 均不存在
- **THEN** `master` 被快进到发布提交，tag `ui-v0.19.0` 与同名正式（非 prerelease）Release 被创建并附带四个平台产物
- **AND** 远端 `releasing/ui-v0.19.0` 分支在最后被删除

#### Scenario: 构建期间 master 前进

- **WHEN** publish 开始时 `origin/master` 含有发布提交不包含的新提交
- **THEN** publish 失败并提示重新发布，不向 `master` 推送，不创建 tag/Release，不删除发布分支

#### Scenario: 部分成功后重跑

- **WHEN** 上一次运行已把 `master` 快进并创建了 tag，但在上传产物时失败
- **THEN** 重跑 publish 跳过对 `master` 的推送、复用已有 tag 与 Release、补传产物，成功后删除发布分支

#### Scenario: 已存在的 tag 指向不同提交

- **WHEN** `ui-v0.19.0` tag 已存在但不指向发布提交
- **THEN** publish 失败，不移动或覆盖该 tag，也不删除发布分支
