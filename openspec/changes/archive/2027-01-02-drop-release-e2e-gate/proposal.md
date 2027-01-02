## Why

`release-publish.yml` 在四平台构建后跑全量 E2E（`e2e_windows` / `e2e_macos` / `e2e_linux`）的门禁在首次真实发布（`releasing/ui-v0.18.2`）中暴露：全量 E2E 每平台串行 25–36 分钟，且多处用例在 GitHub-hosted runner 上失败或环境不适配（Linux 无文件管理器的 `shell.openPath`、tooltip 浮层遮挡、点击退出竞态、已读不回提醒立即停止的进程清理竞态、Windows 保存超时），导致发布流水线被长时间阻塞且 `publish` 始终无法到达。发布阶段应回到「四平台构建完成 → publish」，E2E 继续作为本地/devbox 的定向验证，不放进发布门禁。

## What Changes

- 从 `.github/workflows/release-publish.yml` 移除：
  - 三个 build job 的 `Archive unpacked app` / `Upload unpacked artifact` 步骤（不再上传 unpacked tar.gz artifact，安装包 artifact 照旧）；
  - 独立 `e2e_windows` / `e2e_macos` / `e2e_linux` job；
  - `publish.needs` 中的三个 `e2e_*` 依赖，恢复为 `validate, verify, build_windows, build_macos, build_linux`。
- 撤回 `ui-release` 规范中的「Release Publish 打包后 E2E 门禁」requirement，Purpose 去掉「打包后 E2E 门禁」表述；更新 `CLAUDE.md` 发布说明，注明发布 CI 不跑 E2E（E2E 仍在本地/devbox 按需定向执行）。
- 保留原有的 `release-bump.yml`、`release-publish.yml` 拆分、prerelease 发布与人工晋级逻辑不变。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui-release`: 移除「Release Publish 打包后 E2E 门禁」要求；publish 仅依赖 validate/verify/三平台 build。

## Impact

- 修改 `.github/workflows/release-publish.yml`（删除 e2e jobs、unpacked artifact 步骤与 publish 依赖）。
- 更新 `CLAUDE.md` 发布说明；主 spec `ui-release` 删除对应 requirement。
- 不修改应用源码、E2E 用例、`playwright.config.ts` 与其他 workflow。
