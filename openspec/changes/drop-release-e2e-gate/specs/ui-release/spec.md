## REMOVED Requirements

### Requirement: Release Publish 打包后 E2E 门禁

**Reason**: 发布阶段全量 E2E 门禁在首次真实发布中每平台耗时 25–36 分钟且多处用例在 GitHub-hosted runner 上因环境/交互问题失败，阻塞发布；按用户决定发布 CI 不再包含 E2E，回到「四平台构建完成 → publish」。

**Migration**: E2E 继续保留在仓库中，由开发者在本地/devbox 按改动范围定向运行（CLAUDE.md 的 E2E 约定不变）；发布流水线只保留 `validate` → `test`（静态校验 + 单测/覆盖率）→ `verify` → 四平台构建 → `publish`，并删除 `e2e_windows` / `e2e_macos` / `e2e_linux` job 与 unpacked artifact 上传/下载步骤。
