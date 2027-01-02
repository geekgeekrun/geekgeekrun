## Context

见 `proposal.md` 的 Why。当前 `dev` 上 `release-publish.yml` 由 `validate → test(4 平台矩阵) → verify → build_windows / build_macos(2 arch) / build_linux → e2e_windows / e2e_macos(2 arch) / e2e_linux → publish` 组成；build job 额外归档并上传 unpacked tar.gz artifact（`retention-days: 1`），e2e job 下载后运行完整 `pnpm test:e2e`。首次发布运行 `53237207453` 中，validate/test/verify/构建全部通过，三个 e2e job 失败（arm64 排队取消），publish 跳过。

## Goals / Non-Goals

**Goals:**

- 发布流水线恢复为「validate → test → verify → 四平台构建 → publish」，构建成功即进入 publish（发布 prerelease Release，等待人工晋级）。
- 清理不再使用的 unpacked artifact 上传/下载步骤与 `e2e_*` job，避免每次发布上传数百 MB 临时产物和浪费 runner 时间。
- 规范与文档准确反映发布 CI 不再包含 E2E。

**Non-Goals:**

- 不删除 `e2e/` 用例、`playwright.config.ts`、`@playwright/test` 依赖或本地 E2E 能力（仍按 CLAUDE.md 在本地/devbox 定向执行）。
- 不修改 `ci.yml`（日常 CI 本来就不跑 E2E）、`release-bump.yml`、prerelease/人工晋级逻辑、构建/发布步骤。
- 不修复此次 E2E 失败暴露的用例/环境/业务问题（另开变更处理）。

## Decisions

### D1：彻底移除 release-publish 中的 E2E 相关 job 与 artifact 传递

- 删除 `e2e_windows`、`e2e_macos`、`e2e_linux` 三个 job；
- 删除 `build_windows` / `build_macos` / `build_linux` 中的 `Archive unpacked app` 与 `Upload unpacked artifact` 步骤；保留安装包 `Upload artifact`（`binary-geekgeekrun-ui-*`）不变；
- `publish.needs` 改回 `[validate, verify, build_windows, build_macos, build_linux]`；
- 更新文件头部注释，去掉 E2E 门禁说明。

理由：用户决定发布阶段不再跑 E2E；保留 unpacked artifact 上传没有消费方，应一并删除以免浪费体积/时间。`publish` 原有的 `verify` 必填检查与三平台构建成功条件保留，仍保证单测/覆盖率/类型检查/构建通过后才发布。

### D2：规范用 REMOVED requirement，历史归档不动

在 `openspec/specs/ui-release/spec.md` 删除「Release Publish 打包后 E2E 门禁」requirement，Purpose 去掉 E2E 门禁描述；之前已归档的 `add-release-e2e-gate` / `e2e-artifact-jobs` 作为历史记录保留，不重写历史提交。本次变更以 `REMOVED Requirements` delta + 新归档表达回退。

## Risks / Trade-offs

- [发布产物不再经过 E2E 启动验证] → 接受此权衡；发布只保证静态校验、单测/覆盖率、类型棘轮与四平台构建成功；E2E 仍在本地/devbox 由开发者按改动范围定向执行。
- [未来若想恢复 E2E 门禁，需要重做 job/artifact 传递] → 历史归档的 `add-release-e2e-gate` / `e2e-artifact-jobs` 保留了实现细节可参考；当前工作流保持简单。
- [已失败的 `releasing/ui-v0.18.2` 仍指向旧 workflow] → 需在合入本变更并让发布分支带上新版 `release-publish.yml` 后重新触发 Release Publish（或重新发布）。

## Migration Plan

1. 在 `dev` 切出的分支实现 workflow 与规范/文档更新，YAML 解析校验通过。
2. 合入 `dev`，让发布分支更新到包含新 workflow 的提交后重跑 Release Publish；或按现有发布流程重新生成 `releasing/<component>-v<version>`。
3. 回滚：恢复 `release-publish.yml` 与 spec 的上一版提交即可重新启用 E2E 门禁。
