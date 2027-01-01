## 1. 本地发布命令

- [x] 1.1 扩展 `packages/ui/scripts/steps/increase-package-version.mjs`：支持按 `patch|minor|major` 递增与按精确 `X.Y.Z` 设置版本，只写 `packages/ui/package.json` 与 `packages/ui/src/common/build-info.json`；新增单测覆盖递增、精确设置、非法版本拒绝。
- [x] 1.2 新增 `packages/ui/scripts/steps/release-flow.mjs`：导出纯函数（解析目标版本、校验严格 `X.Y.Z`、计算下一版本、校验发布分支名、判断合并输出是否 Already up to date）与接受注入 git runner 的编排函数，覆盖 dev/branch 校验、`origin/dev` 快进、创建 `releasing/ui-vX.Y.Z`、合入 `origin/master`（已最新跳过、冲突中止并切回 dev 删除分支）、升版本提交、推送发布分支；单测覆盖 spec 中的冲突/不干净/已存在/非法版本场景。
- [x] 1.3 重写 `packages/ui/scripts/release-new-version.mjs` 为 CLI：接受 `patch|minor|major|X.Y.Z` 参数，缺省交互选择；移除旧的 `release-version.mjs` 推 tag / `git add -A` 路径；确认 `pnpm --filter geekgeekrun-ui release` 入口仍可用。
- [x] 1.4 运行新增单测（`pnpm exec vitest run packages/ui/scripts`）通过。（devbox：2 个测试文件 / 36 个用例全部通过；会话中 devbox SSH 曾不可达，恢复后执行）

## 2. release-ci 工作流

- [x] 2.1 新增 `.github/workflows/release-ci.yml`：`push.branches: ['releasing/ui-v*']`、`concurrency: ui-release`（`cancel-in-progress: false`）、顶层 `contents: read`；`validate` job 校验分支名正则、`packages/ui/package.json` 版本一致、`origin/master` 是 HEAD 祖先。
- [x] 2.2 添加 `test` 矩阵 job（`windows-2022`、`ubuntu-22.04`、`macos-15-intel`、`macos-15`）运行 `verify:modules` / `verify:worker-clean` / `verify:typecheck-ratchet` 与单测（ubuntu 跑 `test:coverage`，其余 `test:unit`），并添加非矩阵汇总 job `verify`（`needs: [test]`）。
- [x] 2.3 迁移 `release-ui.yml` 的构建步骤为 `build_windows` / `build_macos`（intel+arm64 矩阵）/ `build_linux`，均 `needs: [verify]`、只读权限并注入 `VITE_APP_GTAG_*`，产物名保持与更新器兼容。
- [x] 2.4 添加 `publish` job（`needs` 全部构建，`contents: write`）：`fetch-depth: 0`、校验 `origin/master` 祖先关系（不成立失败）、tag 校验/创建、快进推 master、下载产物、`gh release create/upload` 正式 release（`--generate-notes`）、最后删除 `releasing/*` 分支；实现部分成功后重跑的幂等分支。
- [x] 2.5 删除 `.github/workflows/release-ui.yml`，并用 YAML 解析校验 `release-ci.yml` 可解析、`on`/`jobs` 结构符合预期。

## 3. 文档

- [x] 3.1 更新 `CLAUDE.md` 的发布说明：`pnpm --filter geekgeekrun-ui release` 命令、`releasing/ui-vX.Y.Z` 触发 `release-ci`、`master` ruleset 配置要求（必填 `verify`、Restrict deletions、Block force pushes、无 PR 规则/无 bypass）。

## 4. 校验

- [x] 4.1 运行 `openspec validate branch-driven-ui-release --strict` 通过。
- [x] 4.2 运行 `pnpm run verify:modules`、`pnpm run verify:worker-clean`、`pnpm run verify:typecheck-ratchet` 通过。（devbox：917 个内部引用可解析；worker 依赖干净；类型错误 92 低于基线 93、语法错误 0）
- [x] 4.3 运行 `pnpm test:unit` 全量通过。（devbox：287 个测试文件 / 2940 passed / 13 skipped；`pnpm test:coverage` 行覆盖率 85.44% ≥ 80%）
  - 附带修复：`MainLayout/index.test.ts` 写死旧版本号 `0.17.5(42)`，dev 上 build-info 已是 `0.18.0(43)`，原本即红，且新发布流程升版本后每次都会失败；改为从 `build-info.json` 动态读取断言（提交 `5851c9e2`）。
- [x] 4.4 按 `CLAUDE.md` 流程归档本变更（`openspec archive branch-driven-ui-release --yes`）并单独提交。
