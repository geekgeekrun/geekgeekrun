# ui-release Specification

## Purpose
定义 geekgeekrun 的发布流程（当前注册组件为 UI）：本地命令从 `dev` 准备 `releasing/<component>-v<X.Y.Z>` 发布分支；`Release Bump` 工作流（`release-bump.yml`）在远端完成版本号升级并触发 `Release Publish` 工作流（`release-publish.yml`）完成四平台测试、构建及打包后 E2E 门禁，全部通过后自动把发布提交快进到 `master`、打 `<component>-v<X.Y.Z>` tag 并发布 prerelease GitHub Release（等待人工在 GitHub 页面手动改为正式 Release）。

## Requirements

### Requirement: 发布分支命名与触发隔离

发布分支名 MUST 使用统一语法 `releasing/<component>-v<X.Y.Z>`：`<component>` 为 kebab-case 组件名（允许连字符，如 `ui`、`lib-a-b-c`），`<X>`、`<Y>`、`<Z>` 为非负整数；对应 tag 名 MUST 为 `<component>-v<X.Y.Z>`。本地命令、`Release Bump` 与 `Release Publish` MUST 共用同一份发布组件注册表（组件名 → 版本源 `package.json`，可选 `build-info.json`），当前只注册 `ui`（版本源 `packages/ui/package.json`、`packages/ui/src/common/build-info.json`）。

发布流程由两个独立工作流组成：`.github/workflows/release-bump.yml`（名称 `Release Bump`）MUST 由推送到 `releasing/*` 分支触发；`.github/workflows/release-publish.yml`（名称 `Release Publish`）MUST 仅由 `workflow_dispatch` 触发（由 Release Bump 调用）。日常 CI（`ci.yml`）的 push 触发范围 MUST 只包含 `master` 与 `dev`，因此推送 `releasing/*` 分支 MUST NOT 触发 `ci.yml`。版本 tag（`ui-v*` / `<component>-v*`）推送 MUST NOT 触发任何构建/发布工作流。

Release Bump 与 Release Publish 的 `validate` MUST 在后续步骤之前：用正则 ^releasing/([a-z0-9]+(?:-[a-z0-9]+)*)-v(\d+\.\d+\.\d+)$ 解析分支名得到 component 与 version；断言 component 在发布组件注册表中；读取该组件注册的 `package.json` 版本并比较——分支版本大于 `package.json` 版本时状态为 `needs-bump`，两者相等时状态为 `bumped`，分支版本小于 `package.json` 版本、版本格式非法、组件未注册或分支名不匹配时 MUST 立即失败。Release Publish 的 `validate` MUST 额外要求 state=`bumped`，否则失败并提示由推送发布分支触发 Release Bump 完成升版本。

#### Scenario: 合法发布分支触发 release-ci

- **WHEN** 用户把提交推送到 `releasing/ui-v0.19.0`，且该提交上 `packages/ui/package.json` 的版本为 `0.18.1`（分支版本更大）
- **THEN** 仅 `Release Bump` 工作流被触发，`ci.yml` 不被触发
- **AND** `validate` 通过并输出 component=`ui`、version=`0.19.0`、tag=`ui-v0.19.0`、state=`needs-bump`

#### Scenario: 分支名与 package.json 版本不一致

- **WHEN** 推送 `releasing/ui-v0.19.0` 但该提交上 `packages/ui/package.json` 的版本是 `0.18.1`
- **THEN** Release Bump 的 `validate` 通过并输出 state=`needs-bump`（分支版本大于 `package.json` 版本，由远端 bump 升级）
- **AND** 若分支版本小于 `package.json` 版本（版本回退），`validate` 在 bump、测试与构建之前失败

#### Scenario: 已升级版本的分支进入后续流水线

- **WHEN** `workflow_dispatch` 在 `releasing/ui-v0.19.0` 上触发 `Release Publish`，且该提交上 `packages/ui/package.json` 的版本为 `0.19.0`
- **THEN** Release Publish 的 `validate` 通过并输出 state=`bumped`
- **AND** 测试、构建与 publish 正常执行

#### Scenario: 含连字符的组件名被正确解析

- **WHEN** 分支为 `releasing/lib-a-b-c-v1.2.3`
- **THEN** 解析得到 component=`lib-a-b-c`、version=`1.2.3`
- **AND** 若 `lib-a-b-c` 未在组件注册表中注册，则 `validate` 失败并提示未注册组件

#### Scenario: 未注册组件被拒绝

- **WHEN** 向 `releasing/foo-v1.0.0` 推送，且 `foo` 不在组件注册表中
- **THEN** Release Bump 在 bump、测试与构建之前失败并提示未注册组件

#### Scenario: 非法发布分支名被拒绝

- **WHEN** 向 `releasing/ui-vtest` 或 `releasing/ui-v0.19` 推送
- **THEN** Release Bump 在 bump、测试与构建之前失败并给出分支名校验错误

#### Scenario: 推送版本 tag 不再触发旧发布流程

- **WHEN** 推送 `ui-v0.19.0` 或其他 `<component>-v<X.Y.Z>` tag
- **THEN** 不触发任何发布构建工作流

#### Scenario: Release Publish 拒绝未升版本的分支

- **WHEN** `workflow_dispatch` 在 `releasing/ui-v0.19.0` 上触发 `Release Publish`，但该提交 `packages/ui/package.json` 版本仍为 `0.18.1`
- **THEN** Release Publish 的 `validate` 失败（state=`needs-bump`，不等于 `bumped`），测试、构建与 publish 均不运行

### Requirement: 本地发布命令准备发布分支

`packages/ui` 的 `release` 脚本（经 `pnpm --filter geekgeekrun-ui release` 调用）MUST 按以下顺序准备并推送发布分支（支持 `--component <name>`，默认 `ui`，组件必须在注册表中）：

1. 要求当前分支为 `dev` 且工作区干净，否则报错退出且不创建任何分支/提交；
2. 获取远端最新状态，并保证本地 `dev` 包含最新 `origin/dev`（处于其后则快进，分叉则报错退出）；
3. 以**只读**方式确定目标版本：以 `dev` 与 `origin/master` 中较新的该组件 `package.json` 版本为基准，按 `patch` / `minor` / `major` 或显式 `X.Y.Z` 计算；目标版本 MUST 是严格三段数字且大于基准版本；若本地或远端已存在同名发布分支或 `<component>-v<X.Y.Z>` tag，命令 MUST 在创建分支前失败；
4. 创建 `releasing/<component>-v<X.Y.Z>` 分支；
5. 合入最新 `origin/master`：若已是最新则跳过合并；若无冲突则生成合并（或直接快进）；若发生冲突 MUST 中止合并、切回 `dev`、删除刚创建的发布分支并报错退出；
6. 推送 `releasing/<component>-v<X.Y.Z>` 到 `origin` 以触发 `Release Bump` 工作流。

该命令 MUST NOT 修改任何版本文件、MUST NOT 在本地产生提交、MUST NOT 向 `master` 推送、MUST NOT 创建 tag 或 GitHub Release；版本号升级与提交由远端 `Release Bump` 完成。目标版本 MAY 由命令行参数指定（`patch` / `minor` / `major` 或显式 `X.Y.Z`），未指定时 MUST 交互选择。

#### Scenario: 从最新 dev 成功准备并推送发布分支

- **WHEN** 当前在干净的 `dev` 分支、本地与 `origin/dev` 一致、`origin/master` 已包含于 `dev`，用户选择 `minor` 发布且当前版本为 `0.18.0`
- **THEN** 命令创建 `releasing/ui-v0.19.0`，跳过 merge（已最新），直接推送该分支
- **AND** 本地工作区没有任何文件改动、没有新提交，`dev` 与 `master` 不被修改

#### Scenario: 合入 master 产生冲突时中止并清理

- **WHEN** `origin/master` 与 `dev` 在发布分支上合并产生冲突
- **THEN** 命令执行 `git merge --abort`、切回 `dev`、删除 `releasing/<component>-v<X.Y.Z>` 分支并以非零状态退出
- **AND** 不产生任何提交，也不推送任何 ref

#### Scenario: 工作区不干净或当前不在 dev

- **WHEN** 当前分支不是 `dev`，或工作区存在未提交改动
- **THEN** 命令报错退出，不创建分支、不提交、不推送

#### Scenario: 目标版本非法或已存在

- **WHEN** 指定的目标版本不是 `X.Y.Z`、不大于基准版本，或 `<component>-v<X.Y.Z>` tag / `releasing/<component>-v<X.Y.Z>` 分支已存在
- **THEN** 命令报错退出且不创建分支

#### Scenario: 未注册组件被拒绝

- **WHEN** 使用 `--component foo` 且 `foo` 不在发布组件注册表中
- **THEN** 命令报错退出且不创建任何分支

### Requirement: release-ci 测试门禁与 verify 状态检查

`Release Publish` MUST 在其 `validate` 通过（state=`bumped`）后，于三个平台、四种架构组合上并行执行静态校验与单元测试：`windows-2022`（x64）、`ubuntu-22.04`（x64）、`macos-15-intel`（x64）、`macos-15`（arm64）。每个组合 MUST 运行 `verify:modules`、`verify:worker-clean`、`verify:typecheck-ratchet` 与单元测试；覆盖率门槛（`test:coverage`）MUST 至少在 ubuntu 组合上判定。

所有测试组合通过后，工作流 MUST 产生一个名为 `verify` 的非矩阵汇总检查并使其在发布提交（即远端 bump 提交）上成功（供 `master` 规则集的必填状态检查识别）。任一静态校验或测试组合失败时 MUST NOT 进入构建与发布阶段。`Release Bump` 工作流 MUST NOT 包含测试、构建或 `verify` job。

#### Scenario: 四平台测试全部通过

- **WHEN** state=`bumped` 的 `releasing/ui-v0.19.0` 触发 `Release Publish` 且四个测试组合全部通过
- **THEN** 远端 bump 提交上存在名为 `verify` 且结论为成功的检查
- **AND** 各平台构建任务随后开始

#### Scenario: 任一平台测试失败

- **WHEN** 四个测试组合中任意一个失败
- **THEN** `verify` 不成功，构建与 publish 任务不运行
- **AND** `master` 与 tag 不被修改，`releasing/ui-v0.19.0` 分支保留

#### Scenario: bump 轮次不运行测试

- **WHEN** 首次推送 `releasing/ui-v0.19.0` 触发 `Release Bump`
- **THEN** Release Bump 只包含升版本准备 job，不运行测试、构建与 `verify`
- **AND** 测试、构建与 `verify` 只属于由 `workflow_dispatch` 触发的 `Release Publish`

### Requirement: 四平台产物构建

在 `verify` 通过后，`Release Publish` MUST 构建并上传以下四个平台的产物，且构建任务 MUST 仅拥有只读仓库权限（`contents: read`）：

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

publish 任务 MUST 仅在 `Release Publish` 的 `validate`（要求 state=`bumped`）、`verify` 与全部构建任务成功后运行，且 MUST 先确认 `origin/master` 仍是发布提交（发布分支 tip）的祖先：若不是（说明 `master` 已前进），MUST 失败并且 MUST NOT 把新 `master` 合并进发布分支后再推送，以失败提示重新发布。确认通过后 MUST 依次完成：

1. 以 `GITHUB_TOKEN` 将 `master` 快进到发布提交（`master` 已指向该提交时跳过）；
2. 在该提交上创建 tag `<component>-v<X.Y.Z>`（当前注册的 UI 组件为 `ui-v<X.Y.Z>`）；
3. 创建**标记为 prerelease** 的 GitHub Release（`--prerelease`，tag 为 `<component>-v<X.Y.Z>`，附自动生成的发布说明），上传全部平台产物；publish MUST NOT 自动取消 prerelease 标记；
4. 仅在以上全部成功后删除远端 `releasing/<component>-v<X.Y.Z>` 分支。

GitHub Release 由人工在 GitHub Release 页面手动将 prerelease 改为正式 Release（取消 prerelease 标记）后，App 内更新器才会发现并提示升级；publish 流程 MUST 不替人工完成该晋级。

publish 任务 MUST 具备幂等重跑能力：`master` 已指向发布提交时跳过推送；tag 已存在且指向发布提交时复用（指向其他提交则失败）；Release 已存在时复用并补传/覆盖产物，且 MUST NOT 修改该 Release 已存在的 prerelease / draft 状态（不自动把 prerelease 晋级为正式，也不把人工已晋级的正式 Release 降回 prerelease）。任何一步失败时 MUST NOT 删除发布分支，且不得产生部分新状态之外的额外修改；重跑工作流 MUST 能从失败处继续完成发布。

#### Scenario: 正常发布

- **WHEN** state=`bumped`、`verify` 与四平台构建成功、`origin/master` 是发布提交的祖先、`ui-v0.19.0` tag 与 Release 均不存在
- **THEN** `master` 被快进到发布提交，tag `ui-v0.19.0` 与同名 **prerelease** Release 被创建并附带四个平台产物
- **AND** 远端 `releasing/ui-v0.19.0` 分支在最后被删除
- **AND** 该 Release 保持 prerelease 状态，等待人工在 GitHub 页面手动改为正式 Release

#### Scenario: 构建期间 master 前进

- **WHEN** publish 开始时 `origin/master` 含有发布提交不包含的新提交
- **THEN** publish 失败并提示重新发布，不向 `master` 推送，不创建 tag/Release，不删除发布分支

#### Scenario: 部分成功后重跑

- **WHEN** 上一次运行已把 `master` 快进并创建了 tag，但在上传产物时失败
- **THEN** 重跑 publish 跳过对 `master` 的推送、复用已有 tag 与 Release、补传产物，成功后删除发布分支
- **AND** 重跑不修改已有 Release 的 prerelease 状态

#### Scenario: 已存在的 tag 指向不同提交

- **WHEN** `ui-v0.19.0` tag 已存在但不指向发布提交
- **THEN** publish 失败，不移动或覆盖该 tag，也不删除发布分支

#### Scenario: 人工晋级为正式 Release

- **WHEN** CI 已创建 prerelease 的 `ui-v0.19.0` Release，人工在 GitHub Release 页面取消 prerelease 标记将其改为正式 Release
- **THEN** App 内更新器（只选择非 draft 且非 prerelease 的 Release）能够发现 `0.19.0` 新版本
- **AND** 在人工晋级之前，客户端更新器不会把该 prerelease 版本视为可用更新

### Requirement: 远端版本号升级与二次触发

`release-bump.yml`（名称 `Release Bump`）MUST 只包含一个执行 job，权限为 `contents: write` 与 `actions: write`。该 job MUST：校验分支名/组件/版本并判定 state（`needs-bump` / `bumped`）；当 state=`needs-bump` 时确认远端 tag `<component>-v<X.Y.Z>` 不存在（已存在则失败且不做任何修改），在远端 runner 上把该组件注册的版本文件升级到分支名中的版本——`package.json` 的 `version`，以及若注册了 `build-info.json` 则同步 `version`、`name`、`buildVersion`（原值 +1）、`buildTime` 与 `buildHash`（当前 HEAD）；只暂存并提交这些版本文件，提交信息 MUST 为 `chore(release): <component>-v<X.Y.Z>`；以 `GITHUB_TOKEN` 将提交推送回 `releasing/<component>-v<X.Y.Z>`。当 state=`bumped` 时 MUST 不修改任何文件、不提交、不推送。完成 bump 逻辑后（无论 state 为 `needs-bump` 还是 `bumped`），该 job MUST 以 `GITHUB_TOKEN` 调用 `workflow_dispatch` 在发布分支上触发 `release-publish.yml`。

发布流程 MUST 保证不会因远端 bump 提交形成循环：以 `GITHUB_TOKEN` 推送 bump 提交不会触发 `release-bump.yml` 的 push run；`Release Publish` 只能由 `workflow_dispatch` 产生，其 `validate` 要求 state=`bumped`。`Release Publish` 的 `verify` 检查 MUST 挂在远端 bump 提交上，使 `publish` 快进 `master` 时满足规则集必填检查。

`workflow_dispatch` 触发依赖 workflow 文件存在于仓库默认分支（`master`）；首次启用发布流程前，`master` 上 MUST 已存在包含 `workflow_dispatch` 触发的 `release-publish.yml`（以及 `release-bump.yml`）。

#### Scenario: 首次推送由远端完成版本升级并触发第二轮

- **WHEN** 推送 `releasing/ui-v0.19.0` 且 `packages/ui/package.json` 版本为 `0.18.1`
- **THEN** Release Bump 的 `validate` 输出 state=`needs-bump`，在远端写入 `package.json` 与 `build-info.json` 的版本 `0.19.0` 并提交 `chore(release): ui-v0.19.0`
- **AND** bump 提交被以 `GITHUB_TOKEN` 推回 `releasing/ui-v0.19.0`，随后在该分支上以 `workflow_dispatch` 触发 `Release Publish`
- **AND** Release Bump 不包含测试、构建与 publish

#### Scenario: 第二轮 run 跳过 bump 并正常测试构建

- **WHEN** `Release Publish` 在 bump 提交上执行（`packages/ui/package.json` 版本已为 `0.19.0`）
- **THEN** Release Publish 不包含 bump job，不修改任何版本文件
- **AND** `verify` 检查在该 bump 提交上成功，后续构建与 publish 执行

#### Scenario: tag 已存在时拒绝 bump

- **WHEN** 推送 `releasing/ui-v0.19.0` 且远端已存在 tag `ui-v0.19.0`
- **THEN** Release Bump 失败，不创建提交、不推送、不 dispatch `Release Publish`

### Requirement: Release Publish 打包后 E2E 门禁

`Release Publish` MUST 把 E2E 门禁实现为独立的 `e2e_windows`、`e2e_macos`（x64 与 arm64 矩阵）、`e2e_linux` job，而不是内联在 build job 内。三个 build job（`build_windows`、`build_macos`、`build_linux`）MUST 在各自构建/打包完成后，把 electron-builder 产出的 unpacked 应用目录归档（`tar.gz`，保留符号链接与可执行权限）并上传为独立 artifact（`unpacked-geekgeekrun-ui-<平台/架构>-<sha>`，短保留期）；安装包 artifact 的上传保持不变。build job MUST NOT 运行 E2E 或安装 E2E 专用依赖（Playwright 浏览器、xvfb）。

`e2e_windows`（`needs: build_windows`）、`e2e_macos`（`needs: build_macos`，x64/arm64 矩阵）、`e2e_linux`（`needs: build_linux`）MUST 在各自平台 runner 上下载对应 unpacked artifact 并解压回 `packages/ui/dist/` 下的平台目录，安装依赖与 Playwright 浏览器（`chromium`、`firefox`，供 `anti-detection.spec.ts` 使用），然后运行完整 `pnpm test:e2e`。E2E MUST 针对该 unpacked 生产包启动应用（由 E2E fixture 在 `packages/ui/dist/` 中解析出的打包可执行文件），MUST NOT 依赖开发服务器或裸 electron 运行模式，MUST NOT 在 E2E job 内重新构建应用。Linux E2E job MUST 安装 `xvfb` 及 Electron 运行所需系统库，并在虚拟显示（`xvfb-run --auto-servernum`）下运行 E2E；Windows 与 macOS 直接在 runner 桌面环境运行。

`publish` MUST 依赖 `e2e_windows`、`e2e_macos`、`e2e_linux` 全部成功；任一平台 E2E job 失败 MUST 使 `publish` 不运行（不快进 `master`、不创建 tag/Release、不删除发布分支）。所有平台构建与 E2E 成功后才允许进入 `publish`。

#### Scenario: 四平台打包后 E2E 全部通过

- **WHEN** `Release Publish` 的 `build_windows`、`build_macos`（x64、arm64）、`build_linux` 各自构建出安装包并上传 unpacked artifact，随后 `e2e_windows`、`e2e_macos`（x64、arm64）、`e2e_linux` 下载对应 artifact 并运行 `pnpm test:e2e` 全部通过
- **THEN** 三个平台安装包 artifact 已上传
- **AND** `publish` 在 `verify`、所有平台构建与所有 E2E job 成功后执行

#### Scenario: 某平台 E2E 失败阻断发布

- **WHEN** 任一 `e2e_*` job 中的 `pnpm test:e2e` 失败
- **THEN** 该 E2E job 失败
- **AND** `publish` 不运行，`master`、tag 与 Release 均不更新，发布分支保留

#### Scenario: E2E 针对真实 unpacked 生产包运行

- **WHEN** 平台 E2E job 执行 E2E
- **THEN** 它使用 build job 上传的 unpacked artifact 解压出的打包可执行文件（如 Windows 的 `dist/win-unpacked/geekgeekrun.exe`、macOS 的 `dist/mac*/GeekGeekRun.app`、Linux 的 `dist/linux-unpacked/geekgeekrun*`）
- **AND** 不使用 `pnpm dev` 开发服务或「裸 electron + electron-vite out」的退化启动模式

#### Scenario: Linux 在虚拟显示下运行 E2E

- **WHEN** `e2e_linux` 执行 E2E
- **THEN** 该 job 安装 `xvfb` 与运行库、安装 Playwright 浏览器，并以 `xvfb-run --auto-servernum pnpm test:e2e` 运行
- **AND** `publish` 仅在包括该 job 在内的所有依赖通过后执行

#### Scenario: E2E 作为独立 job 通过 artifact 获取产物

- **WHEN** `Release Publish` 运行
- **THEN** Actions 流水线图中 build job 之后存在独立的 `e2e_windows`、`e2e_macos`、`e2e_linux` 节点，分别 `needs` 对应 build job
- **AND** build job 只上传安装包与 unpacked artifact，不执行 E2E；E2E job 不重新构建应用，只下载 artifact 并运行测试
