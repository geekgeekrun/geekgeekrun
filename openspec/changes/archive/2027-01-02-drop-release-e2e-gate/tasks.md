## 1. 移除 release-publish 的 E2E 门禁

- [x] 1.1 删除 `release-publish.yml` 的 `e2e_windows`、`e2e_macos`、`e2e_linux` 三个 job。
- [x] 1.2 删除 `build_windows` / `build_macos` / `build_linux` 中的 `Archive unpacked app` 与 `Upload unpacked artifact` 步骤，保留安装包 `Upload artifact`。
- [x] 1.3 `publish.needs` 改回 `[validate, verify, build_windows, build_macos, build_linux]`，更新 workflow 顶部注释去掉 E2E 说明。
- [x] 1.4 用 YAML 解析校验：不存在 `e2e_*` job、不存在 `unpacked-*` artifact 步骤、`publish.needs` 仅含 validate/verify/build_*、三个 build job 仅上传安装包 artifact。

## 2. 文档、规范与归档

- [x] 2.1 更新 `CLAUDE.md` 发布说明：去掉 E2E 门禁描述，改为「发布 CI 不跑 E2E；E2E 仍在本地/devbox 按需定向执行」。
- [x] 2.2 更新主 spec Purpose 去掉「打包后 E2E 门禁」，归档时移除 `Release Publish 打包后 E2E 门禁` requirement。
- [x] 2.3 `openspec validate drop-release-e2e-gate --strict` 通过；归档变更并单独提交。
