## MODIFIED Requirements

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
