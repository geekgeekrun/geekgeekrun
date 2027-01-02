## Why

当前 `release-publish.yml` 的 `publish` 直接创建非 prerelease 的正式 GitHub Release，CI 一绿客户端更新器就能看到新版本并提示升级。发布方希望在客户端可发现之前保留一个人工确认点：CI 发布只创建 **prerelease**，由人确认后在 GitHub Release 页面手动取消 prerelease 标记，晋级为正式 Release。

## What Changes

- `release-publish.yml` 的 `publish` 步骤：
  - 新建 Release 时加 `--prerelease`（其余 `--title "$TAG" --generate-notes` 与上传统一不变）；
  - Release 已存在（重跑场景）时只 `gh release upload --clobber` 补传产物，**不再执行 `gh release edit --prerelease=false`**，避免把人工已晋级为正式的 Release 降回 prerelease，也不自动替人晋级。
- 更新 `ui-release` 规范（「自动快进 master、打 tag 并发布正式 Release」改为默认发布 prerelease + 人工晋级）与 `CLAUDE.md` 发布说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui-release`: `publish` 创建的 GitHub Release 默认标记为 prerelease，等待人工在 GitHub 页面改为正式 Release；重跑保持已有 Release 的 prerelease 状态不变。

## Impact

- 修改 `.github/workflows/release-publish.yml` 的 `publish` 步骤（`gh release create` 加 `--prerelease`，移除已有 Release 的 `gh release edit`）。
- 更新 `CLAUDE.md` 发布说明；主 spec `ui-release` 对应 requirement 更新。
- 不修改应用代码、更新器逻辑与 E2E/单测；App 内更新器仍只认非 prerelease，因此人工晋级前客户端不会看到新版本（符合预期）。
